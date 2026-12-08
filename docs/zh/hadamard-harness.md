# Hadamard Harness：独立产品、安装与开发

**Hadamard Harness** 是 Hadamard 系列中可独立运行的最小单 Agent 产品。它面向一次具体的工程任务：检查仓库、修改文件、运行验证、审查 Diff，并在进程重启后恢复运行。

> 同一个 npm 包仍然提供**完整的 Hadamard SDK 与交互式套件**（TUI、GUI、App Server、ACP）。独立 Harness 刻意只保留最小内核：不包含 Team、Workflow、MCP、Skill、Memory、Bridge、Hcanvas、子 Agent 或远程会话。

> **包名说明：** Hadamard Harness 属于 [`actoviq-agent-sdk`](https://www.npmjs.com/package/actoviq-agent-sdk)；独立画布产品单独发布为 [`hadamard-canvas`](https://www.npmjs.com/package/hadamard-canvas)。产品、仓库、CLI 与配置路径统一使用 **Hadamard**（[`hadamard-*`](https://github.com/DeconBear/hadamard)、`~/.hadamard`、`.hadamard/`）。

## 环境要求

- Node.js 22.13+ 或 Node.js 24
- 在 `~/.hadamard/settings.json` 中配置任意 Anthropic 兼容或 OpenAI 兼容模型提供商

## 安装

SDK 或 CLI 用法：

```bash
npm install actoviq-agent-sdk
```

全局安装后，`hadamard`、`hadamard-tui`、`hadamard-gui` 与 `hadamard-harness` 会出现在 `PATH` 中：

```bash
npm install -g actoviq-agent-sdk
```

提供商配置位于 `~/.hadamard/settings.json`。

## 独立 Harness

### 桌面模式

```bash
npx hadamard-harness [工作目录]
```

打开一个独立的 Electron 窗口，由仅绑定本机的 HTTP 服务提供后端。初始工作区默认是当前目录；运行后可在左侧栏点击 **Change** 切换工作区。在仓库内构建后用以下命令启动：

```bash
npm run gui:harness
```

### Web / 无头模式

```bash
npx hadamard-harness --web --workdir <目录>
```

启动后输出一行 JSON，包含 `url`、`token` 与 `uiUrl`，并持续提供同一套 UI 直到进程退出。常用参数：

- `--port <端口>` —— 固定本地端口（默认随机）
- `--data-dir <目录>` —— 覆盖 Harness 数据根目录（各工作区数据库与最近工作区列表）
- `--permission-mode default|acceptEdits|bypassPermissions` —— 默认任务权限模式
- `--fake-provider` —— 使用确定性 Provider，便于测试和 UI 开发

### 最小内核包含什么

- 一个本地工作区选择器；每个工作区拥有独立的单 Agent 循环、任务、运行与 Checkpoint。
- 一个模型选择器：列出已配置的默认模型、min/medium/max 档位与 fallback 模型；任务保留所选模型，后续运行可显式切换。
- 恰好六个工具：`Read`、`Glob`、`Grep`、`Edit`、`Write`、`Bash`。
- 仅注入 `AGENTS.md` 作为项目上下文；不注入 memory、skills、rules 或 workflow 图。每个新 Run 都会重新读取它，中断恢复仍沿用原 Run 的 Agent 配置。
- 通过已配置的 Hadamard 提供商进行真实流式模型调用；上下文接近模型窗口时进行完整摘要压缩，原始 Session 保持 append-only，并记录摘要用量。
- 修改类工具需要审批；支持 Stop/取消；权限模式显式可选。副作用工具可能在崩溃前已执行时，需要人工对账，不会自动重放。
- 用 SQLite 持久化 Session / Task / Run / Event，任务可跨页面刷新或进程重启。
- 从持久化运行检查点恢复，包括待审批状态和副作用对账。
- 审查抽屉提供工作区级 Git Diff、文件 Checkpoint、可取消的宿主验证证据与运行历史。Git Diff 可能包含其他任务和用户修改；文件 Checkpoint 只覆盖 `Edit`/`Write`，执行过 Bash 的 Run 必须明确确认只进行部分恢复，Shell 修改不会被回滚。
- 最小任务型 UI 与 Electron 外壳；不会导入完整 Hadamard GUI。

### 工作区选择

点击左侧栏的 **Change** 打开另一个文件夹。对话框支持普通路径、带引号的 Windows 路径与 `~` 家目录路径；桌面端还提供原生 **Browse…** 文件夹选择器。最近工作区会被记住，并在下次本地启动（未显式传 `--workdir`）时自动恢复最后一个工作区。最近列表保存在 `~/.hadamard/harness/workspaces.json`。切换工作区会切换任务列表与 Agent 的工作目录；原工作区的任务仍保存在原目录下。

### 模型选择

输入框下方的模型选择器列出已配置的默认模型、`min` / `medium` / `max` 档位与 fallback 模型。新任务使用当前选中的模型；对已有任务，切换模型后发送或开始下一次运行会更新该任务的模型，历史运行保留原模型。模型 ID 会原样传给已配置的 Hadamard 提供商。

### 存储位置

每个工作区在 `~/.hadamard/harness/workspaces/<工作区哈希>/` 下拥有独立数据目录，包含 `harness.sqlite`、Checkpoints 与完整命令输出 Artifacts；模型和工具预览单独限制大小。工作区本身不会被当作数据库目录。最近工作区索引位于 `~/.hadamard/harness/workspaces.json`。重新打开工作区时，旧版单工作区布局的数据会自动迁移。测试时可使用 `--data-dir` 移动整个数据根。

### 安全边界

独立 Harness **仅支持本地模式**，没有云端执行模式；它面向可信本地工作：

- HTTP 服务只绑定 `127.0.0.1`，每个 API 请求都需要随机会话 token。
- 文件工具被限制在工作区内，路径逃逸会被拒绝。
- 非只读 Bash 命令需要审批。Bash 以当前用户的操作系统权限运行，**不是**操作系统级沙箱；运行不可信代码时请使用一次性工作区。
- 提供商凭据从常规 Hadamard 设置读取，不会暴露给浏览器 UI。

### 验证命令

创建任务时可以在“新建任务”对话框中可选地填写宿主验证命令（每行一条）。模型结束后，Harness 自己运行这些命令，并记录命令、退出码、耗时与有界输出预览。任务以该验证结果进入审查；模型自己的完成声明不会被当作验证证据。Stop 既可以取消模型运行，也可以取消正在执行的验证进程。只有勾选“验收前必须通过验证”时，失败验证才会阻止验收。

## 开发与验证

```bash
npm run typecheck
npx vitest run harness      # Harness 单元/集成测试
npm run build               # 清理 + 编译 + UI bundle
npm run build:harness       # 只重建 Harness UI bundle
npm run test:harness:e2e    # 使用确定性 Fake Provider 的浏览器 E2E
npm run test:harness:desktop:e2e # 使用同一 Fake Provider 的真实 Electron 桌面 E2E
```

Harness 源码位于 `src/harness/`，公共 API/领域契约位于 `src/harness/contracts.ts`。架构检查要求它与完整 GUI 以及 Team/Workflow/Bridge 等高级模块保持独立。Fake Provider E2E 无需凭据即可验证产品与故障路径；真实 Provider 的 Live Smoke 是独立的发布检查，二者不能相互替代。

## SDK 快速开始

完整 Hadamard SDK 仍可用于自定义集成：

```ts
import { createAgentSdk, loadDefaultHadamardSettings } from 'actoviq-agent-sdk';

await loadDefaultHadamardSettings();
const sdk = await createAgentSdk();

const result = await sdk.run('什么是 compare-and-swap？');
console.log(result.text);

await sdk.close();
```

在仓库内运行示例：

```bash
npm run example:hadamard-quickstart
```

## 完整交互式套件

### 终端 UI

```bash
npx hadamard-tui [工作目录]
```

输入消息并回车，在 Claude Code 风格的终端 REPL 中与 Agent 对话。`/` 打开斜杠命令菜单（`/team`、`/bridge`、`/plan`、`/mcp`、`/doctor` 等）。常用参数：`--model`、`--permission-mode`、`--resume <会话ID>`、`--continue`。

### 桌面 GUI

```bash
npx hadamard-gui [工作目录]
```

打开完整 Electron 应用（项目、会话、Agent graph、Team、Workflow、Skills、Memory、MCP 等）。可视化 Agent graph 编辑器仍在迭代；生产工作流建议优先使用已保存的 Team 与 `/team`。

## 界面与模块

完整应用仍可通过既有模块界面启动只显示 Agent 的窗口：

```bash
npx hadamard-gui --surface harness [工作目录]
npx hadamard-gui --surface canvas [工作目录]
```

`npx hadamard-harness` 是上面描述的独立最小产品，不是完整套件的模块窗口。完整应用的 **Harness** / **Canvas** 模块在 **Settings → Personalization → Modules** 中配置。参见 [界面与模块](./surfaces-and-modules.md)。

独立画布产品使用单独的包：

```bash
npm install -g hadamard-canvas
hcanvas desktop --workspace <目录>
```

## 文档

- 文档站点：https://deconbear.github.io/hadamard/
- 独立 Hadamard Canvas：[Hadamard Canvas (hcanvas)](./hadamard-canvas.md)
- 英文教程：[docs/en/README.md](./README.md) · 中文教程：[docs/zh/README.md](../zh/README.md)
- 外部 CLI Bridge 指南：[Bridge runtime](./bridge-runtime.md)
- 安全策略：[SECURITY.md](https://github.com/DeconBear/hadamard/blob/main/SECURITY.md)
