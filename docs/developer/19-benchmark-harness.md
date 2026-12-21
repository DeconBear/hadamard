# 19 — Benchmark Harness

## Architecture

The benchmark harness evaluates agent behavior across task suites by running
SDK instances in isolated workspaces and grading deterministic end states.
It compares Hadamard SDK, hadamard-bridge-sdk, and the official Claude Agent SDK.

Location: `bench/*`

### Design Principles

- **Isolated workspaces**: each trial runs in a copied temp directory
- **Deterministic graders**: final state checks (test passes, file contents,
  event counts), not prompt compliance
- **No forced recipes**: the agent prompt contains the task, not the solution
- **Behavior signals**: optional expectations (min subagent calls, max tool
  errors) affect behavior score only

## Module Design

### Files

| File | Role |
|---|---|
| `bench/runner.ts` | Main benchmark runner |
| `bench/run-parity.ts` | Three-way parity comparison runner |
| `bench/types.ts` | Benchmark case, report, grader types |
| `bench/agents/clean-sdk-runner.ts` | Hadamard SDK benchmark wrapper |
| `bench/agents/bridge-sdk-runner.ts` | Bridge SDK benchmark wrapper |
| `bench/agents/official-claude-sdk-runner.ts` | Official Claude Agent SDK wrapper |
| `bench/cases/` | Benchmark case definitions (JSON) |
| `bench/fixtures/` | Isolated workspace fixtures |
| `bench/adapters/` | External benchmark suite adapters |

### Case Definition

```json
{
  "name": "workflow-multi-module-parallel",
  "description": "Fix bugs across 3 independent modules using parallel subagents",
  "runtimeTarget": "parity",
  "fixture": "bench/fixtures/workflow/multi-module-regression",
  "instruction": "Because the modules are independent, delegate each module's investigation and fix to a separate subagent running in parallel.",
  "graders": [
    { "type": "file_contains", "path": "modules/math/calc.js", "contains": "price * (1 + rate)" },
    { "type": "file_contains", "path": "modules/string/format.js", "contains": ".toLowerCase()" }
  ],
  "behaviorExpectations": {
    "minSubagentCalls": 3,
    "minBackgroundSubagentCalls": 2
  }
}
```

### Grading Dimensions

| Dimension | Weight | What It Measures |
|---|---|---|
| **Deterministic** | Primary | File contents, test pass/fail, exact output match |
| **Behavior** | Secondary | Subagent calls, skill use, tool error rate |
| **Trajectory** | Diagnostic | Request count, token usage, timing |

### Agent Runners

Each runner is a standalone script that:
1. Reads the case definition
2. Copies the fixture to an isolated temp directory
3. Initializes the SDK (Hadamard, Bridge, or Official)
4. Sends the instruction as the agent prompt
5. Records all events, tool calls, and results
6. Runs graders against the final workspace state
7. Outputs a structured report

```typescript
// clean-sdk-runner.ts (simplified)
const sdk = await createAgentSdk({
  workDir: workspace,
  tools: createHadamardCoreTools({ cwd: workspace }),
  permissionMode: 'bypassPermissions',
});
const result = await sdk.run(instruction, {
  systemPrompt: BENCHMARK_SYSTEM_PROMPT,
  maxToolIterations: maxTurns,
});
// Run graders, write report
```

### Parity Runner

`bench/run-parity.ts` runs the same case against all three runtimes and produces
a comparison table:

```
| Runtime | Passed | Total | Pass Rate |
|---|---:|---:|---:|
| Hadamard SDK | 8 | 8 | 100.00% |
| hadamard-bridge-sdk | 8 | 8 | 100.00% |
| Official Claude Agent SDK | 7 | 8 | 87.50% |
```

## Code Details

### `bench/runner.ts` — Core Loop

```typescript
async function runBenchmark(options: BenchmarkOptions): Promise<BenchmarkReport> {
  for (const caseDef of options.cases) {
    // 1. Validate case definition
    // 2. Copy fixture to isolated workspace
    // 3. Build agent command (SDK runner + case-specific args)
    // 4. Execute agent (child process or in-process)
    // 5. Run graders against workspace
    // 6. Collect trajectory events
    // 7. Write trial report
  }
  // Aggregate into suite report
}
```

### Grader Types

| Grader | What It Checks |
|---|---|
| `file_contains` | File contains specific string |
| `file_equals` | File exactly matches gold content |
| `test_passes` | `node test.mjs` exits 0 |
| `command_output` | Shell command output matches pattern |
| `no_file_exists` | File does NOT exist (safety checks) |

### Report Structure

```
bench/reports/
├── clean-sdk/          # Hadamard SDK trial reports
│   └── trajectories/   # JSONL per-trial event logs
├── bridge-sdk/         # Bridge SDK trial reports
├── official-claude-sdk/# Official SDK trial reports
└── parity/             # Comparison reports
```

### Budget Propagation

```typescript
// Case declares budget.maxTurns:
//   → Hadamard SDK: HADAMARD_BENCH_MAX_TOOL_ITERATIONS env var
//   → Bridge SDK: --max-turns CLI flag
//   → Official SDK: maxTurns option
// No declared budget:
//   → All runtimes run uncapped (Infinity)
```

### Behavior Expectations

```typescript
interface BehaviorExpectations {
  minSubagentCalls?: number;         // Minimum expected Agent/Task calls
  minBackgroundSubagentCalls?: number;// Minimum expected background delegations
  maxToolErrors?: number;            // Maximum tolerable tool errors
  requiredSkillNames?: string[];     // Skills that should be used
  minSkillUseCount?: number;         // Minimum skill invocations
}
```

These affect the **behavior score** only. They don't replace deterministic
graders and don't force a prescribed tool sequence in the prompt.


## Operating policy (moved from AGENTS.md)

Benchmark work lives under `bench/`. Use isolated copied workspaces, deterministic end-state graders, and repeated trials where practical. The agent prompt should contain the user-style task and relevant workspace context, not the hidden grader, gold fix, or a forced implementation recipe.

Keep harness internals out of the agent-visible workspace. Trial instruction, output, trajectory, and runner session files should live in a sibling temporary internal directory, and benchmark wrappers should clear `HADAMARD_BENCH_*` variables before starting the agent loop. Treat access to `.hadamard-bench`, `hadamard-bench-internal`, `goldCommand`, `bench/cases`, or `bench/reports` from agent tool calls as a benchmark policy failure.

Do not over-constrain models in benchmark tasks. Avoid requiring a specific plan format, tool order, command sequence, or code structure unless that constraint is part of the real task being measured. Prefer grading final observable state: tests pass, files contain expected content, workflow events are correct, or unsafe actions are denied.

Each benchmark case should declare a `runtimeTarget`: `clean-sdk`, `bridge-sdk`, `official-claude-sdk`, `parity`, or `external-agent`. Use `parity` when the purpose is to compare Hadamard SDK against hadamard-bridge-sdk/Claude Code behavior. Keep reports and temporary workspaces generated-only; do not treat `bench/reports/` output as source.

Benchmark reports should preserve both deterministic scoring and behavior traces. Keep `passed` tied to final graders, and log metrics such as LLM request/turn count, tool call count, tool errors, subagent usage, skill usage, permission denials, token usage, cost, and event count whenever the runtime exposes them. Do not turn those metrics into prompt constraints; they are evidence for comparing general Claude Code-like agent capability.

Benchmark runtime budgets must be applied consistently across compared agents. When a case declares `budget.maxTurns`, pass it to hadamard-bridge-sdk and official Claude Agent SDK as their turn limit and to Hadamard SDK as `maxToolIterations` / `HADAMARD_BENCH_MAX_TOOL_ITERATIONS`; otherwise Hadamard SDK can be unfairly truncated while other runtimes receive the full budget. When a case declares no turn budget, all compared runtimes (including Hadamard SDK) run uncapped.

Use `behaviorExpectations` for optional benchmark score signals such as minimum subagent calls, minimum skill use, or maximum tool errors. These expectations should affect the behavior score and comparison report only; they must not replace deterministic graders or force a prescribed ReAct script in the task prompt.

The complex benchmark suite should cover the local deterministic capability families already represented under `bench/cases/complex/`: coding, terminal/devops, workflow/subagent-oriented decomposition, skills, dialogue/policy/tool API, local docs/web research, memory/log debugging, and safety/prompt-injection resistance. Add new cases to these families before adding broad new benchmark categories.

Each trial may archive a JSONL trajectory under `bench/reports/<report>/trajectories/`. Trajectories should record observable events such as LLM requests, assistant messages, tool calls/results, subagent starts/results, skill loads, permission decisions, harness command verification, grader results, compaction, and errors. Do not store private chain-of-thought; keep trajectory entries to auditable summaries and structured metadata.

Long-running benchmark wrappers should stream trajectory and metrics while the agent is active instead of waiting for the final SDK result. If a provider request fails after partial progress, the report should still preserve request count, tool calls/results, permission decisions, and the error event. Hadamard SDK requests must apply request-size budgeting before provider calls, keep history **append-only** (no sliding-window rewrite of earlier `tool_result` content — that breaks automatic prefix caches such as DeepSeek), artifact very large tool outputs at write time, and use **full summary compact** when the context window is exceeded.

Use the existing commands when validating benchmark work:

- `npm run bench:smoke`: gold-mode harness smoke validation.
- `npm run bench:complex`: gold-mode validation for all complex local cases.
- `npm run bench:complex:clean`: real Hadamard SDK run over all complex cases.
- `npm run bench:complex:parity`: Hadamard SDK, hadamard-bridge-sdk, and official Claude Agent SDK comparison over complex cases.
- `npm run bench:complex:parity:repeated`: three-trial complex parity run for variance checks.
- `npm run bench:adapt:example`: external-style manifest adapter smoke test.

Large external suites such as SWE-bench, Terminal-Bench, WebArena, and OSWorld should be integrated through `bench/adapters/` manifests rather than vendored wholesale. Keep those integrations opt-in unless the required external environment is small, deterministic, and practical for local CI.
