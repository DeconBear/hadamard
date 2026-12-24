# Hadamard Harness & Canvas

[![CI](https://github.com/DeconBear/hadamard/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/DeconBear/hadamard/actions/workflows/ci.yml)
[![Publish npm Package](https://github.com/DeconBear/hadamard/actions/workflows/publish-npm.yml/badge.svg?branch=main)](https://github.com/DeconBear/hadamard/actions/workflows/publish-npm.yml)
[![npm version](https://img.shields.io/npm/v/hadamard-canvas)](https://www.npmjs.com/package/hadamard-canvas)
[![Hcanvas](https://img.shields.io/badge/hcanvas-0.1.33-6d5bd0)](https://github.com/DeconBear/hadamard/releases)
[![Docs](https://img.shields.io/badge/docs-github%20pages-0f766e)](https://deconbear.github.io/hadamard/)

[English](./README.md) | [中文](./README-zh.md)

**Hadamard Canvas（Hcanvas）** 是一个面向工程与科研工作的本地优先 AI 原生画布。它是 Hadamard 仓库中的独立画布产品：人类和 Agent 共用同一份文档模型，既有桌面应用，也提供供 Agent 直接读取和修改的 CLI/HTTP 接口。

Hadamard 是一系列围绕 LLM Harness 展开的工具：**Hadamard Harness** 提供独立最小单 Agent 产品，以及完整的 agent runtime、工作流与桥接能力；**Hadamard Canvas** 则是独立的可视化工作台，未来还会有更多互补工具。Hadamard Harness 的安装与开发说明已移到 [docs/zh/hadamard-harness.md](./docs/zh/hadamard-harness.md)。

<p align="center">
  <img src="./docs/assets/screenshots/hcanvas-canvas.png" alt="Hadamard Canvas——Canvas 页面，包含 Markdown、HTML、代码和形状块，以及页面检查器和插件面板" width="100%">
</p>
<p align="center"><em>Hcanvas：一份本地文档，人和 Agent 编辑同样的页面、块和 HTML。</em></p>

## 为什么用 Hcanvas

大多数可视化工具最终要么只面向人，要么只面向 Agent。Hcanvas 坚持一份本地文档模型：

- **人**可以拖拽、排版，直接编辑 HTML/CSS，使用形状、图片、演示模式，以及自动布局和智能连线。
- **Agent**可以使用 JSON-first 的 CLI/HTTP 协议，借助稳定 ID、patch、修订历史和提案机制工作。
- **两者**编辑同一批页面，不需要导出成另一种格式。

Hcanvas 独立运行，拥有自己的版本（0.1.33）和 release tag（hcanvas-v*）。它会自动连接独立的 Hadamard 桌面应用来提供 Agent；Hcanvas 不再内置 Agent UI。

## Quick start with AI Agents

如果用户让你安装或配置 Hcanvas，按下面的精简清单操作。不要漏掉 Hcanvas Agent Skill：它让后续 Agent 会话自动知道怎样使用 CLI。npm 路径会同时安装 CLI 和可选的 Electron 桌面启动器。

把下面这段提示词复制给你的 Agent：

~~~text
帮我安装 Hadamard Canvas。请阅读 https://github.com/DeconBear/hadamard/blob/main/README-zh.md 的 Quick start with AI Agents 部分，识别我的操作系统；如有需要安装 Node.js 22.13+；安装 CLI，执行 `hcanvas skill install` 安装 Hcanvas Agent Skill，验证两者并汇报结果。安装系统软件或修改 PATH 前请先征求我的同意。
~~~

1. 检查 `node --version` 是否为 22.13.0+；Node 24 同样受支持。
2. 执行 `npm install -g hadamard-canvas` 安装 CLI。
3. 执行 `hcanvas skill install` 安装 Hcanvas Agent Skill。它会写入 `~/.agents/skills/hcanvas/SKILL.md`，之后会扫描 `.agents/skills` 的 Agent 就能在后续会话中自动发现 Hcanvas CLI 工作流。项目级副本用 `--project <目录>`（写入 `.agents/skills/hcanvas`）；其他技能目录用 `--dest <目录>`（例如 Claude Code 的 `~/.claude/skills/hcanvas`）。
4. 确认 `hcanvas --help` 和 `hcanvas guide` 可以运行，然后执行 `hcanvas desktop --workspace <目录>` 启动桌面版。
5. 使用可写的工作目录（默认 `~/.hcanvas`），不要删除用户已有文档。
6. 汇报 Node/npm、`hadamard-canvas` 版本、已安装的 skill 路径、工作目录和启动模式。

Hcanvas skill 说明了 CLI 的基本约定：先运行 `hcanvas context --json`，写入前先读、用 `--base-revision` 和 `--dry-run`，新页面优先 `compose`，最后用 `lint` 验证。安装后请重开或新开一个 Agent 会话，让技能目录刷新。

Page Inspector 还会显示 **Canvas ID** 和 **Page ID** 及复制按钮；右键页面也可以复制。需要让 Agent 修改某个画布或页面时，把这些 ID 发给它。

在 **Windows** 上，Hcanvas 桌面安装包也会自动部署内置的 `hcanvas` CLI 与 Hcanvas Agent Skill。桌面内置 CLI 优先于 npm 安装的 CLI，首次切换时会显示一次性提示。上面的 npm 安装路径仍然是 headless/CI 以及 macOS/Linux 的推荐方式；两条渠道发布同一份 CLI 代码和相同版本。

## 主要能力

### Git 更改、分支与版本差异

- 项目位于 Git worktree 时会出现 **Git** 侧栏：文件级 stage/unstage、discard、ignore、commit/amend、分支新建/切换/重命名/删除、合并冲突继续/中止、revert，以及把单个文件恢复到旧版本。
- 提交图显示本地/远程分支与 tag，支持第一父提交 diff、任意 ref 比较、并排 diff，以及针对 Hcanvas 文档 JSON 的**语义 diff** 和 Notebook 渲染预览。
- fetch/pull/push 使用系统 Git 凭据，永不 force push；Hcanvas 不保存 token、不自动 commit，并通过 `hcanvas git ...` 提供同一能力。
### 适合不同工作的页面类型

- **HTML 页面**：沙箱渲染，可原地编辑文本/样式，也可打开源码编辑器；SVG 文本标签使用紧凑浮层编辑。
- **Canvas 页面**：固定尺寸的幻灯片/页面画布。
- **Infinite 页面**：无边界坐标，可自由缩放和平移。
- **Markdown 文档页**：适合长文、论文和研究报告。
- 页面拖拽排序、缩略图、页面母版。

### 完整的内容工具箱

- HTML、文本、Markdown、代码、图片、LaTeX/MathML 公式和 66 个 PPT 风格形状。
- 曲线、箭头、手绘、frame、连接线，支持原生控制点和绑定关系。
- Markdown 富文本编辑、公式编辑和源码模式。
- 内联实时取色器，支持饱和度/色相调整与屏幕取色。
- 内置 **Inter**、**Source Serif 4**、**JetBrains Mono**，并提供系统字体选项。
- 内置 **Slider** 组件、声明式插件块，以及可在应用内编辑和校验 manifest 的 **Plugin Studio**；支持页面模板插件。
- 触控板导航：双指平移、捏合缩放、Shift+滚轮横向平移。
- HTML 文本与 SVG 图示标签支持行内 KaTeX，点击公式即可编辑 LaTeX 源码。

### Agent 原生设计

- CLI-first 协议，可读取、修改和审阅文档。
- 面向 Agent 的 `read --format layout` 紧凑视图、`lint` 检查、高层 `compose` 场景和机器可读 schema。
- 简短上下文/搜索、紧凑幂等写回、compose 模板、文字自动适配、箭头路由和本地图片上传。
- HTML 使用稳定的 data-hc-id，Canvas 内容使用稳定 block ID。
- Page Inspector 和页面右键菜单可复制 **Canvas ID** 与 **Page ID**。
- 实时 Agent 在线状态与光标显示。
- 提案机制，应用前可以先审阅。
- 有上限的修订历史，支持恢复和对比。

### 面向交付

- HTML、PDF、PNG、视觉 PPTX、可编辑 PPTX 和 DOCX 导出。
- 全屏演示，支持演讲者备注和文档阅读布局。
- 本地文件、资源与项目目录，无需云账户。
- 中英文界面，可在 **Projects** 页面切换。
- 全局数据位置可配置，保存在安装目录之外。

## 运行 Hcanvas

### 桌面安装包

从 [GitHub Releases](https://github.com/DeconBear/hadamard/releases) 下载独立 Hcanvas 构建，查找 hcanvas-v0.1.33 release：

- **Windows：**Hadamard-Canvas-Setup-*.exe 安装包或 Hadamard-Canvas-*-portable.exe 便携版
- **macOS：**Hadamard-Canvas-*.dmg 或 Hadamard-Canvas-*.zip（x64 与 arm64）
- **Linux：**Hadamard-Canvas-*.AppImage 或 Hadamard-Canvas-*.deb（x64）

在 **Windows** 上，Setup 安装包也会安装并更新内置的 `hcanvas` CLI 与 Hcanvas Agent Skill：把一个 wrapper 目录前置到用户 PATH，同步 `~/.agents/skills/hcanvas`，并在每次 Hcanvas 更新（包括自动更新）时刷新两者。如果已有 npm 安装的 `hcanvas`，桌面内置 CLI 优先，首次切换会显示一次性提示。卸载会移除 wrapper/PATH 项，已同步的 skill 保留。便携版 `.exe` 保持自包含，不会修改 PATH。

macOS 和 Linux 的桌面安装包目前仍只包含 Electron 应用；请使用 npm CLI。

### npm

通过 npm 或源码运行 Hcanvas 需要 Node.js 22.13+ 或 Node.js 24。

~~~bash
npm install -g hadamard-canvas
hcanvas desktop --workspace C:\Users\<you>\hcanvas
~~~

不做全局安装时，也可以通过 npm 临时运行：

~~~bash
npx hadamard-canvas desktop --workspace C:\Users\<you>\hcanvas
~~~

`hadamard-canvas` 包提供 `hadamard-canvas`、`hcanvas`、`hcanvas-desktop` 三个 CLI 入口。交互界面统一使用 Electron 桌面窗口：

~~~bash
hcanvas desktop --workspace <目录>   # Electron 桌面窗口
~~~

### 没有桌面应用时使用 npm CLI

npm CLI 不依赖 Hcanvas 桌面应用也能工作：

- `hcanvas serve --workspace <目录> --port 4319` 启动本地 Hcanvas 服务；启动 JSON 包含 `url`（本地/CLI）、`token`、`urls`、`accessUrls`（带 token 的浏览器链接）与 `requiresUiToken`。加 `--open` 可在本机打开浏览器。
- `hcanvas workspace init`、`hcanvas skill install`、`hcanvas doctor`、`hcanvas guide`、`hcanvas schema`、`hcanvas extension ...`、`hcanvas projects list`、`hcanvas template list`、`hcanvas audit local`、`hcanvas --version` 不需要运行中的服务。
- 文档命令（`read`、`apply`、`propose`、`compose`、`export`、`skills` 等）需要运行中的 `hcanvas serve` 或其他 Hcanvas 服务；可用 `--url <url> --token <token>` 连接已有服务。
- 只有 `hcanvas desktop` 需要 Electron（npm 包的 optional 依赖）。

**远程访问。** 服务默认只绑定 `127.0.0.1`。无界面服务器推荐用 SSH 隧道：服务器上运行 `hcanvas serve --workspace /srv/hcanvas --port 4319`，本机运行 `ssh -N -L 4319:127.0.0.1:4319 user@host`，再打开 `http://127.0.0.1:4319/`。局域网直连用 `--host 0.0.0.0`：输出中的 `url` 仍是给 CLI/daemon 用的 loopback 地址，`accessUrls` 是带 token 的浏览器链接。只要服务绑定非 loopback，或通过非 loopback 的 Host 头经反向代理访问，浏览器 UI 就必须使用带 token 的 URL（之后会设置 HttpOnly cookie）。拿到 access URL 的人可读写工作区，因此不可信网络请用 SSH、TLS 或带认证的反向代理。浏览器模式下一个服务只挂载一个工作区；Projects 会给出切换项目的 `hcanvas serve --project <目录>` 命令，而数据目录修改、更新、原生文件夹定位仍仅桌面端可用。

### 从源码运行

~~~bash
npm install
npm run build
node bin/hcanvas-desktop.js --workspace ./hcanvas-demo
~~~

### 数据与项目

默认情况下，Hcanvas 将文档保存在 ~/.hcanvas。**Projects** 页面可以注册项目目录、在新窗口打开项目，并修改全局数据位置。Windows 上的应用设置位于：

~~~text
%APPDATA%\Hadamard Canvas\hcanvas-settings.json
~~~

每个项目的数据保存在项目目录下的 .hcanvas/ 中。

## 文档

- Hcanvas 完整指南：[docs/zh/hadamard-canvas.md](./docs/zh/hadamard-canvas.md)
- Hcanvas English docs: [docs/en/hadamard-canvas.md](./docs/en/hadamard-canvas.md)
- 开发者文档与仓库地图：[docs/zh/developer/README.md](./docs/zh/developer/README.md) · [docs/zh/developer/repository-map.md](./docs/zh/developer/repository-map.md)
- Hadamard harness 安装与开发：[docs/zh/hadamard-harness.md](./docs/zh/hadamard-harness.md) · [English](./docs/en/hadamard-harness.md)
- 文档站：https://deconbear.github.io/hadamard/
- Harness 教程：[docs/zh/README.md](./docs/zh/README.md) · [docs/en/README.md](./docs/en/README.md)
- 安全政策：[SECURITY.md](./SECURITY.md)

## Hadamard Harness

**Hadamard Harness** 有两层相关能力：

- **独立最小 Harness**：由 `hadamard-harness` 启动的独立本地单 Agent 产品，支持运行时工作区选择与已配置模型选择，恰好六个工具（Read/Glob/Grep/Edit/Write/Bash）、仅注入 AGENTS.md、权限审批、停止/取消、可恢复的 Task/Run、Diff/Checkpoint/验证证据，以及最小 Electron/Web UI。它刻意不包含 Team、Workflow、MCP、Skill、Memory、Bridge 或子 Agent。
- **完整 Hadamard SDK 与套件**：同一个 npm 包继续提供完整的 TypeScript runtime、TUI、桌面 GUI、App Server、ACP、可选高级模块与 Bridge。

在仓库内构建后启动独立产品：

```bash
npm run gui:harness
# 或无头模式：npx hadamard-harness --web --workdir <目录>
```

完整 runtime 与桌面套件仍处于探索阶段，API 和界面还会变化。Hcanvas 是同一系列中的独立可视化工具；如果你要找的是完整 runtime、SDK、TUI 或桌面套件，请从这里开始：

- [Hadamard Harness：安装与开发](./docs/zh/hadamard-harness.md)
- [Hadamard harness English docs](./docs/en/hadamard-harness.md)

## 参与贡献

欢迎贡献。发现问题或文档缺失，请提交 Issue 或 Pull Request。

基于 [MIT License](./LICENSE) 许可。
