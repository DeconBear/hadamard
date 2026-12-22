# 12 — Compact

## 范围

Hadamard 通过 compact 维持长会话的可用上下文。运行时已移除 durableMemory 管线、
Dream 整合、Memory Proposal，以及 MEMORY.md / memory_summary.md 的自动注入。
项目指令仍来自 AGENTS.md 和已配置的上下文规则；compact 是独立机制。

## 模块

| 文件 | 职责 |
|---|---|
| `runtime/hadamardCompact.ts` | 手动、自动和 reactive 会话压缩 |
| `runtime/conversationEngine.ts` | loop 内阈值检查与 compact 记录 |
| `runtime/hadamardApiMicrocompact.ts` | provider 请求准备与 microcompact 策略 |
| `runtime/toolResultArtifactStore.ts` | 超大工具结果的限额归档 |
| `memory/hadamardMemory.ts` | compact 设置、项目路径和状态门面 |
| `memory/hadamardSessionMemoryState.ts` | 持久化运行计数与恢复状态 |

## 生命周期

1. 每次模型请求前，根据当前模型上下文窗口和 compact 预算估算用量。
2. 达到阈值时，conversation engine 摘要可压缩的历史，同时保留当前工作上下文。
3. provider 拒绝过长 prompt 时，可通过 reactive compact 恢复本轮。
4. compact boundary、计数、失败和连续性元数据随会话保存，resume 不重置恢复状态。
5. 超大工具输出可按总预算归档为 artifact；未触发 compact 时，普通历史在回合之间保持 append-only。

## API

```ts
const result = await session.compact({
  force: true,
  summaryInstructions: '保留未解决的失败和精确文件路径。',
});
if (!result.compacted) console.error(result.reason, result.error);

const state = await session.compactState({ includeBoundaries: true });
console.log(state.compactCount, state.latestBoundary);
```

`/compact` 在交互界面调用同一操作。`/memory status` 仅保留为 compact 状态视图，
不会读取或编辑 durable-memory 文件。
