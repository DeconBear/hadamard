# 12 — Compact

## Scope

Hadamard keeps long conversations usable through compaction. The runtime no longer
includes the durable-memory pipeline, Dream consolidation, memory proposals, or
automatic injection of MEMORY.md and memory_summary.md. Project instructions still
come from AGENTS.md and configured context rules; compact is a separate concern.

## Modules

| File | Role |
|---|---|
| `runtime/hadamardCompact.ts` | Manual, automatic, and reactive session compaction |
| `runtime/conversationEngine.ts` | In-loop threshold checks and compaction records |
| `runtime/hadamardApiMicrocompact.ts` | Provider-request preparation and microcompact policy |
| `runtime/toolResultArtifactStore.ts` | Bounded storage for oversized tool results |
| `memory/hadamardMemory.ts` | Compact settings, project paths, and state facade |
| `memory/hadamardSessionMemoryState.ts` | Persisted runtime counters and recovery state |

## Lifecycle

1. Before a model request, the runtime estimates context usage against the resolved
   model window and compact budget.
2. At the configured threshold, the conversation engine summarizes eligible history
   while preserving the current working context.
3. If a provider rejects an oversized prompt, reactive compact can recover the turn.
4. Compact boundaries, counters, failures, and continuity metadata persist with the
   session so resume keeps recovery state.
5. Oversized tool output may be stored as an artifact subject to aggregate budgets.
   Ordinary history remains append-only between turns unless compact is required.

## API

```ts
const result = await session.compact({
  force: true,
  summaryInstructions: 'Preserve unresolved failures and exact file paths.',
});
if (!result.compacted) console.error(result.reason, result.error);

const state = await session.compactState({ includeBoundaries: true });
console.log(state.compactCount, state.latestBoundary);
```

`/compact` invokes the same operation interactively. `/memory status` is retained as
a compact-status view; it does not read or edit durable-memory files.
