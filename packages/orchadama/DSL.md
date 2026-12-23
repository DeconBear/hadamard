# orchadama DSL and Node Catalogue Specification

Status: v1 implementation-facing specification (2026-12-22)

This document defines the language, semantic AST, node catalogue, restricted
expressions, deterministic Test Run and legacy import behavior implemented by
`src/orchadama/core`. It is the product-owned reference for the v1 editor and
for future compatible releases.

## 1. Document model

An orchadama document is a versioned, JSON-safe semantic AST:

```ts
interface OrchadamaDocument {
  version: 1;
  entry: string;
  nodes: Array<{ id: string; kind: NodeKind; properties: Record<string, JsonValue> }>;
  edges: Array<{ id: string; from: string; to: string; condition?: string }>;
}
```

- Presentation data is not part of the AST. Node positions, optional sizes and
  edge points live in separate `OrchadamaLayoutMetadata` (`version: 1`), keyed
  by node/edge ID.
- The code editor and the canvas edit the same AST. Layout operations do not
  rewrite workflow semantics.
- JSON values in properties are `null`, booleans, finite numbers, strings,
  arrays and plain objects. Non-finite numbers and `undefined` are rejected.
- IDs and property names match `^[A-Za-z_][A-Za-z0-9_-]*$`. The names
  `__proto__`, `prototype` and `constructor` are forbidden.
- Node and edge arrays are ordered. Serialization and simulation preserve
  declaration order; nodes and edges are never sorted by ID.

## 2. Textual DSL grammar

The source is UTF-8 text split into lines. Leading and trailing whitespace on a
line is ignored. Blank lines and lines whose first non-whitespace character is
`#` are comments. Inline `#` comments are not supported.

The first non-blank, non-comment statement must be exactly `orchadama 1`.

```ebnf
program        = header, { statement } ;
header         = "orchadama 1" ;
statement      = entry | node | edge ;
entry          = "entry", id ;
node           = "node", id, kind, { property } ;
edge           = "edge", id, id, "->", id, [ "when", expression ] ;
property       = property_name, "=", json_value ;
id             = /[A-Za-z_][A-Za-z0-9_-]*/ ;
property_name  = /[A-Za-z_][A-Za-z0-9_-]*/ ;
kind           = "input" | "agent" | "tool" | "decision" | "parallel" | "loop" | "output" ;
```

Rules and lexical details:

- `json_value` is one complete JSON value on the same line. Strings use JSON
  escapes; numbers must be finite. Compound objects/arrays are read by balancing
  JSON brackets and must stay on one line.
- Properties are whitespace-separated. Duplicate property names are rejected.
- `entry` may appear at any top-level position after the header, but at most
  once. Serialization always emits header, entry, nodes, edges, with a trailing
  newline.
- Edge expressions must parse as restricted expressions (section 4). The
  expression runs to the end of the line.
- `serializeOrchadama` validates the AST, keeps node and edge declaration
  order, sorts property keys, and emits canonical JSON values.
- Invalid input raises `OrchadamaParseError` or `OrchadamaValidationError`
  with structured diagnostics carrying code, message, and source line/column or
  AST path where available.

Example:

```text
orchadama 1
entry start

node start input
node research agent label="Researcher" prompt={"text":"Research","temperature":0}
node done output

edge e1 start -> research
edge e2 research -> done
```

## 3. Node catalogue and validation

| Kind | Purpose | Outgoing edges | Simulation output (without a mock) |
|---|---|---|---|
| `input` | Entry payload | 0 or 1 | cloned Test Run `input` object |
| `agent` | Agent task (mock only) | 0 or 1 | `null` |
| `tool` | Tool task (mock only) | 0 or 1 | `null` |
| `decision` | Conditional branch | 1 or more | `null` |
| `parallel` | Fork matching edges | 1 or more | `null` |
| `loop` | Bounded iteration point | Usually 1 or more | `{ "iteration": n, "limit": k }` |
| `output` | Terminal output port | 0 | `null` |

Validation rules:

1. `version` is 1; `nodes` and `edges` are arrays; every node/edge ID is valid
   and unique; property names are valid and all property values are finite JSON.
2. `entry` exists in `nodes`.
3. Every edge endpoint exists; every condition parses as a restricted
   expression.
4. `output` nodes have no outgoing edges. `input`, `agent` and `tool` nodes
   have at most one outgoing edge. `decision` and `parallel` require at least
   one outgoing edge. `loop` permits multiple conditional outgoing edges.
5. A `loop` node's optional `maxIterations` property must be a positive integer.
6. Every node must be reachable from `entry` following edge direction, ignoring
   conditions.

Known node properties are ordinary JSON properties preserved in the AST. The
editor and legacy import use `label` (display name), `prompt` (authoring text),
`description` (authoring metadata) and `legacyModel` (imported legacy model
name). Only `maxIterations` on `loop` currently has validation/simulation
semantics. Unknown properties remain inert data and are not executed.

Canvas transactions are applied atomically by `applyOrchadamaCanvasOps`:

- `add-node` appends a cloned node;
- `remove-node` refuses the entry node and removes incident edges;
- `set-label` updates `properties.label`;
- `connect` appends an edge;
- `move-node` updates only layout coordinates (finite values only);
- the final state is validated once after all operations; a failed transaction
  does not replace the last valid canvas state.

## 4. Restricted expressions

Edge conditions use the `when <expression>` clause. The language is a
whitelist AST interpreted directly; it never generates or evaluates JavaScript.

Grammar and precedence, highest first:

```ebnf
or_expr        = and_expr, { "||", and_expr } ;
and_expr       = equality, { "&&", equality } ;
equality       = relational, { ( "==" | "!=" | "===" | "!==" ), relational } ;
relational     = additive, { ( "<" | "<=" | ">" | ">=" ), additive } ;
additive       = multiplicative, { ( "+" | "-" ), multiplicative } ;
multiplicative = unary, { ( "*" | "/" | "%" ), unary } ;
unary          = ( "!" | "-" | "+" ), unary | primary ;
primary        = literal | reference | "(", or_expr, ")" ;
reference      = ( "input" | "nodes" ), { ".", field } ;
literal        = json_string | json_number | "true" | "false" | "null" ;
field          = /[A-Za-z_][A-Za-z0-9_]*/ ;
```

- References resolve only through `input` (the Test Run input object) and
  `nodes` (completed node outputs keyed by node ID). Missing own fields raise
  `EXPRESSION_MISSING_FIELD`. Field tokens allow only letters, digits and
  underscores, so node IDs referenced from expressions should not contain hyphens
  (for example `research_step`, not `research-step`).
- Identifiers other than roots `input`/`nodes` and literals
  `true`/`false`/`null` are rejected.
- Field access uses dot notation only. Fields named `__proto__`, `prototype`
  or `constructor` are rejected. Bracket access is rejected.
- Function calls, constructors, assignment (`=`), object/array literals, arrow
  functions, template literals, statements, optional chaining and brackets are
  rejected at parse time with explicit diagnostics.
- Arithmetic (`+`, `-`, `*`, `/`, `%`) and unary `+`/`-` require
  finite numbers and produce finite numbers (`EXPRESSION_TYPE_ERROR` /
  `EXPRESSION_NON_FINITE` otherwise).
- `&&` and `||` require boolean operands and short-circuit; `!` requires a
  boolean.
- `==`/`===` and `!=`/`!==` compare primitive values only; object/array
  operands fail with `EXPRESSION_TYPE_ERROR`.
- `<`, `<=`, `>`, `>=` require two finite numbers or two strings.
- An edge is selected only when its condition is absent or evaluates to boolean
  `true`. A non-boolean result does not select the edge; an evaluation error
  fails the run.

## 5. Deterministic mock Test Run

`simulateOrchadama` (also exported as `createMockTestRun`) is a deterministic
token scheduler. It never reads clocks or randomness and never invokes models,
tools, ACP, providers, network, filesystem or processes.

Inputs:

- `input`: JSON object supplied by the Test Run panel.
- `mocks`: map from node ID to either one mock
  `{ "output": json }` / `{ "error": "message" }` or an ordered array of
  mocks consumed by visit number (visits past the array length reuse the last
  entry; an empty array is `MOCK_INVALID`).
- `maxSteps`: maximum node activations including control nodes; default 1000,
  valid range 1..100000. Reaching the limit fails with
  `STEP_LIMIT_EXCEEDED`.
- `maxLoopIterations`: default limit for loop nodes without
  `maxIterations`; default 100, valid range 1..10000.

Execution:

1. The queue starts with `entry`; nodes are processed FIFO.
2. Each activation increments the step count and emits `node.started` with
   `visit` count for that node ID.
3. A mock with a string `error` fails with `MOCK_ERROR`. Otherwise the node
   output is the mock `output` when present, the run input for `input`, or
   `null`.
4. For `loop`, the effective limit is `properties.maxIterations` or
   `maxLoopIterations`. A visit above the limit fails with
   `LOOP_LIMIT_EXCEEDED`. The loop output is `{ iteration, limit }` and a
   `loop.iteration` event is emitted.
5. Completed outputs are stored by node ID and `node.completed` is emitted.
6. Outgoing edges are tested in declaration order:
   - for `parallel`, every edge whose condition is true is selected;
   - for all other kinds, only the first edge whose condition is true is
     selected.
   A `decision` with no selected edge fails with `NO_BRANCH_SELECTED`. A
   `parallel` node emits `parallel.forked` with selected edge IDs.
7. Each selected edge emits `edge.selected` and appends its target to the
   queue in declaration order (the only fork/join semantics are this FIFO
   scheduling; there is no wall-clock concurrency).
8. Failure empties the queue, emits `node.failed` when a node ID is available,
   then `run.finished` with `status: "error"` and the error. Otherwise
   `run.finished` carries `status: "success"` and cloned outputs.

Every trace event includes zero-based `index` and the step count at emission.
Repeated runs with the same document, input and mocks produce identical traces
and outputs.

## 6. Legacy import

Import is read-only and rejects executable workflows; it never imports Hadamard
implementation modules.

- Agent Markdown: optional simple YAML-like frontmatter with `name`,
  `description` and `model`; body becomes `prompt`. A single input → agent →
  output document is created. Unknown frontmatter keys produce warnings.
- Declarative Graph JSON: `nodes` are mapped to `input` (legacy `task`),
  `output` (legacy `return`) or `agent`. Coordinates under `ui.x/ui.y` are
  imported into layout. Entry is the first input, else first `entryNodeIds`
  match, else the first node. Missing input/output nodes are synthesized when
  possible. Multi-outgoing agents become `parallel` with a warning. Loop edges,
  legacy conditions, non-completion triggers, undirected edges, visual groups
  and ambiguous references are skipped or downgraded with warnings.
- Agent JSON: `name`, `description`, `prompt`/`systemPrompt` and `model`
  are imported into the same single-agent shape.
- Runtime, credential, bridge, tool, target and permission fields
  (`apiKey`, `baseURL`, `bridgeConfig`, `allowedTools`, `targetRef`,
  `teamRef`, `payloadTemplate`, `permissionMode`, `runtime`) are never
  emitted into the DSL; their names appear only in warnings.
- Files with `script`/`code` fields or executable extensions
  (`.js`, `.mjs`, `.cjs`, `.ts`, `.tsx`) are rejected with
  `UNSUPPORTED_SCRIPT`. Profile collections are rejected until split into
  individual agents.

## 7. Out of scope for v1

The orchadama v1 runtime does not execute real agents, tools, providers, ACP
sessions, schedules, network requests, filesystem operations or processes. Test
Run is explicitly mock-only. The DSL is not a general-purpose programming
language and has no imports, host bindings or arbitrary JavaScript evaluation.
