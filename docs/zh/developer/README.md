# Hadamard SDK 架构参考

面向人类读者和 AI 智能体的架构参考文档。
阅读本文档可以理解仓库的构建方式、设计理念，以及在新增功能或审查设计缺陷时应该从哪里入手。

语言：[English](/developer/README) · [中文](/zh/developer/README)

先看[仓库地图](/zh/developer/repository-map)，了解目录职责、常用命令和贡献规则。

## 模块索引

| # | 页面 | 模块 | 对应源文件 |
|---|---|---|---|
| 01 | [入口与总览](01-entry-and-overview.md) | 公开 API、双 SDK 模型 | `src/index.ts` |
| 02 | [配置管道](02-config-pipeline.md) | 配置解析、模型分级 | `src/config/*` |
| 03 | [ReAct 循环](03-react-loop.md) | 核心 agent 执行引擎 | `src/runtime/conversationEngine.ts` |
| 04 | [Agent 客户端](04-agent-client.md) | 中央编排器类 | `src/runtime/agentClient.ts` |
| 05 | [会话系统](05-session-system.md) | 会话生命周期、检查点 | `src/runtime/agentSession.ts`, `src/storage/sessionStore.ts` |
| 06 | [子代理系统](06-subagent-system.md) | Agent/Task 委派、后台任务 | `src/runtime/hadamardAgents.ts`, `src/runtime/hadamardBackgroundTasks.ts` |
| 07 | [工具系统](07-tool-system.md) | tool() 工厂、核心/文件/Shell 工具 | `src/runtime/tools.ts`, `src/tools/*` |
| 08 | [Provider 层](08-provider-layer.md) | ModelApi、Anthropic/OpenAI 适配器 | `src/runtime/hadamardModelApi.ts`, `src/provider/*` |
| 09 | [上下文注入](09-context-injection.md) | 系统提示词、通知、前缀稳定压缩 | `src/runtime/agentClient.ts`、`src/runtime/hadamardCompact.ts` |
| 10 | [权限系统](10-permissions.md) | 工具权限决策管道 | `src/runtime/hadamardPermissions.ts` |
| 11 | [钩子系统](11-hooks-system.md) | 生命周期钩子 | `src/hooks/hadamardHooks.ts` |
| 12 | [Compact](12-compact.md) | 会话压缩、设置与恢复状态 | `src/memory/*`、`src/runtime/hadamardCompact.ts` |
| 13 | [工作流引擎](13-workflow-engine.md) | DAG 工作流、拓扑排序 | `src/workflow/*` |
| 14 | [Swarm 系统](14-swarm-system.md) | 多 agent 协作、邮箱模式 | `src/swarm/*` |
| 15 | [工作区与 Worktree](15-workspace-and-worktrees.md) | Git worktree 管理 | `src/workspace/*` |
| 16 | [MCP 集成](16-mcp-integration.md) | MCP 连接管理 | `src/mcp/*` |
| 17 | [CLI 与 TUI](17-cli-and-tui.md) | REPL、终端 UI、斜杠命令 | `src/cli/*`, `src/tui/*` |
| 18 | [Bridge SDK 与兼容](18-bridge-sdk-and-parity.md) | 桥接封装、兼容层 | `src/parity/*` |
| 19 | [Benchmark 测试框架](19-benchmark-harness.md) | Benchmark 运行器、用例、评分 | `bench/*` |
| 20 | [耦合与尖锐边缘](20-coupling-and-sharp-edges.md) | 跨模块关注点、已知问题 | (跨模块) |
| 21 | [Model Team 多模型协作](21-model-team.md) | Panel/Router/Discussion/Executor-Reviewer | `src/team/*` |
| 22 | [网络搜索与抓取](22-tavily-and-search.md) | Provider 原生优先，Tavily/Exa 可选后备 | `src/hadamard/search/*`、`src/hadamard/tools/hadamardWebTools.ts` |

## 仓库速览

| 属性 | 值 |
|---|---|
| 语言 | TypeScript (ESM), Zod v4 |
| 核心类 | `HadamardAgentClient` (`src/runtime/agentClient.ts`, ~3820 行) |
| ReAct 引擎 | `executeConversation()` (`src/runtime/conversationEngine.ts`) |
| 存储 | `~/.hadamard/projects/<hash>/` 下的 JSON 文件 |
| CodeGraph | `.codegraph/`, 260 文件, ~4K 节点, ~11K 边 |

## 文档体系

- `docs/developer/` — 英文架构参考
- `docs/zh/developer/` — 中文架构参考（本目录），含[仓库地图](/zh/developer/repository-map)
- `docs/en/` / `docs/zh/` — 面向用户的上手指南
- `docs/adr/` — 架构决策记录
- `plan/` — 仅保存在本地、不发布的有时限实施计划
- `AGENTS.md` — 供 AI agent 与贡献者遵循的统一规则
