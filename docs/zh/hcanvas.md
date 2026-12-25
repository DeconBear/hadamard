---
title: Hcanvas 快速上手
description: 从下载到本地优先、Agent 原生的画布，只需要几分钟。
---

<div class="hc-hero">
  <div class="hc-kicker">Hadamard Canvas · v0.1.34</div>
  <h1>让页面<br /><span>成为工作空间。</span></h1>
  <p class="hc-sub">Hcanvas 是面向严肃视觉工作的本地优先画布。在这里做页面、幻灯片和图示，再让人类与 Agent 通过同一套 JSON-first 接口编辑同一份文档。</p>
  <div class="hc-actions">
    <a class="hc-btn hc-btn-primary" href="#安装">安装 Hcanvas</a>
    <a class="hc-btn" href="https://github.com/DeconBear/hadamard/releases">下载桌面版</a>
  </div>
  <div class="hc-proof">本地优先 · 人类 + Agent · HTML + Canvas + Infinite</div>
</div>

<div class="hc-shot">
  <img src="../assets/screenshots/hcanvas-canvas.png" alt="Hcanvas 工作区，包含页面检查器、画布块和 Agent 插件面板" />
  <p>同一份 Hcanvas 文档：Canvas 页面、可编辑 HTML、Markdown、代码块，以及人和 Agent 共用的检查器。</p>
</div>

> 想按真实界面一步一步操作？先读 [Hcanvas 图解教程：从项目到自动化文档](./hcanvas-tutorial.md)。

## 可以做什么

<div class="hc-grid">
  <div class="hc-card"><h3>HTML 页面</h3><p>编写并直接编辑真实 HTML，在沙箱中预览；需要完全控制时打开源码编辑器。</p></div>
  <div class="hc-card"><h3>Canvas 页面</h3><p>在固定幻灯片画布上混合文本、Markdown、代码、图片、形状、公式、曲线和连接线。</p></div>
  <div class="hc-card"><h3>Infinite 图示</h3><p>无页面边界，自由缩放和平移，适合科研图谱、系统架构图和早期思考。</p></div>
  <div class="hc-card"><h3>可交付文档</h3><p>导出 HTML、PDF、PNG、视觉或可编辑 PPTX、DOCX，并支持带演讲者备注的全屏演示。</p></div>
</div>

## 安装

### 桌面版

从 [GitHub Releases](https://github.com/DeconBear/hadamard/releases) 下载对应平台的安装包：

- **Windows：**`Hadamard-Canvas-Setup-*.exe` 或便携版 `.exe`
- **macOS：**x64 与 arm64 的 `Hadamard-Canvas-*.dmg` 或 `.zip`
- **Linux：**x64 的 `Hadamard-Canvas-*.AppImage` 或 `Hadamard-Canvas-*.deb`

在 **Windows** 上，桌面安装包也会部署内置的 `hcanvas` CLI 与 Hcanvas Agent Skill（加入用户 PATH；桌面内置 CLI 优先于 npm 安装的 CLI，首次切换会显示一次性提示）。macOS/Linux 以及 headless/CI 场景请使用下方的 npm CLI。

### CLI 与 Agent 命令

~~~bash
npm install -g hadamard-canvas
hcanvas desktop --workspace ~/.hcanvas
~~~

npm CLI 要求 Node.js 22.13+ 或 Node.js 24。交互界面统一运行在 Electron 桌面窗口：

~~~bash
hcanvas desktop --workspace ~/.hcanvas  # Electron 桌面窗口
~~~

### 无头服务与远程浏览器 UI

没有桌面应用时，`hcanvas serve --workspace <目录> --port 4319` 会启动无头服务并提供浏览器 UI；加 `--open` 可在本机打开浏览器。启动 JSON 包含 `url`（本地/CLI）、`token`、`urls`、`accessUrls`（带 token 的浏览器链接）与 `requiresUiToken`。`workspace init`、`skill install`、`doctor`、`schema`、`extension`、`template list`、`audit local` 与 `--version` 也可离线使用。

- **本机：**打开 `url`。
- **远程 SSH（推荐）：**服务器上运行 `hcanvas serve --workspace /srv/hcanvas --port 4319`，本机运行 `ssh -N -L 4319:127.0.0.1:4319 user@host`，再打开 `http://127.0.0.1:4319/`。
- **局域网直连：**`hcanvas serve --workspace <目录> --port 4319 --host 0.0.0.0` 会输出带 `?token=...` 的 `accessUrls`。只要绑定非 loopback，或经非 loopback 的 Host 访问，浏览器 UI 就必须使用带 token 的 URL（随后设置 HttpOnly cookie）。拿到 access URL 的人可以读写工作区；不可信网络请使用 SSH、TLS 或带认证的反向代理。
- **浏览器模式：**一个服务服务一个工作区。Projects 会给出切换项目的 `hcanvas serve --project <目录>` 命令；数据根目录、更新安装与原生文件夹定位仍仅桌面端可用。

### 静态只读站点（HTML 包）

`hcanvas export <doc> --format site [--out <目录>] [--single-file]` 会生成可离线打开或直接静态托管的只读站点：

- **目录包**（默认）：`index.html`、`viewer.css`、`viewer.js`、`data.js`，工作区图片/视频资源会复制到 `assets/` 并改写引用。
- **单文件包**（`--single-file`）：把样式、脚本、页面数据与图片内联为一个 `.html`，可直接通过 `file://` 打开。
- **页面展示**：有限画布（canvas）按视口等比适配并支持缩放/平移；无限画布（infinite）保留内容包围盒并在只读相机里平移、滚轮/双指缩放、Fit 复位；HTML 页在沙箱 iframe 中运行；Notebook 页导出为**只读快照**（代码与缓存输出，含表格复制/下载 CSV），**不启动内核、不执行 Python**；未知扩展页显示占位提示。
- **本地预览**：`hcanvas site serve <站点目录|单文件.html> [--port 4320] [--host 127.0.0.1] [--open]` 启动纯静态只读 HTTP 预览，不挂载编辑 API、资源写入或内核接口。
- GUI 导出菜单的 **Static site (single HTML)** 等价于导出单文件站点。

#### 在界面中启动网站预览

打开 **导出 → 网站预览…**，即可在编辑器里导出整个文档并启动只读网站服务。访问范围可选 **仅本机** 或 **局域网**；端口填 `0` 时自动分配可用端口；需要保护时可设置至少 8 个字符的访问密码。通过 HTTPS 反向代理提供访问时，还可把会话 Cookie 标记为 **Secure**。

点击 **导出并启动网站** 后，对话框会列出本机地址和可用的局域网地址，可直接打开或点击 **复制链接**。修改文档后，点击 **更新网站内容** 会把最新修订重新导出到同一目录并复用当前进程；密码保护的网站也不需要重新输入密码。需要更改访问范围、端口、密码或 Cookie 设置时，先点击 **停止服务**。网站是静态快照，后续编辑需要点击 **更新网站内容** 后才会显示。

### 密码访问

`site serve` 和 `site start` 都支持 `--auth`：启动时在终端隐藏输入并确认密码（至少 8 个字符）；非交互环境可设置 `HCANVAS_SITE_PASSWORD`。密码不会出现在命令行参数、URL、实例状态或日志中。后台重启受保护实例时需要重新提供密码。

- 未登录时，页面与静态资源都受保护；登录页通过 `POST /login` 验证，成功后使用内存随机会话和 `HttpOnly; SameSite=Strict` Cookie，默认 12 小时有效；Viewer 提供 **Log out**。
- 登录失败有按 IP 的限流；登录跳转仅允许站内路径；服务重启后旧会话失效。
- 在 HTTPS 反向代理后使用时可加 `--secure-cookie`，让 Cookie 带 `Secure`。公网访问必须配置 HTTPS，不能只依赖密码。
- 这是 HTTP 服务层的保护：**离线的单文件/目录包本身不加密**，拿到文件即可读取，因此需要保密时应只分享受保护的 HTTP 地址，而不是分享 HTML 包。

### 后台长期运行的静态站点

`hcanvas site start <站点目录|单文件.html> [--port 4320] [--host 127.0.0.1] [--open]` 会启动**独立后台进程**，等待站点就绪后 CLI 立即返回；服务不依赖 CLI 终端或 Hcanvas daemon。原有 `site serve` 仍是前台模式。

- `hcanvas site status [id|--port <n>|--target <path>]`：列出后台实例及 PID、URL、运行/停止/异常退出/不可达状态；不带参数列出全部实例。
- `hcanvas site restart <id|--port <n>|--target <path>>`：保留实例 id 与日志并换一个新进程；可加 `--port`、`--host`、`--open`。
- `hcanvas site stop <id|--port <n>|--target <path>>`：验证实例身份后停止；进程无响应或身份无法确认时可显式加 `--force`。
- `hcanvas site logs <id|--port <n>|--target <path>> [--lines 80]`：查看 stdout/stderr 尾部及日志路径。
- 每个实例的 JSON 状态、PID、日志保存在用户配置目录的 `site-services/`（可用 `HCANVAS_CONFIG_HOME` 改写）；同一目标与端口重复 start 会复用健康实例，端口冲突会在启动前报错。

后台实例可以脱离 CLI 长期运行，但本版**不修改系统启动项**，也不提供开机自启或崩溃自动重启；需要这些系统级能力时可再由任务计划程序、NSSM 或 systemd 托管 `site serve`。

## 10 分钟上手

<div class="hc-step"><div class="hc-step-num">1</div><div><strong>选择工作目录</strong><p>从 <code>~/.hcanvas</code> 开始，或用 <code>--project &lt;目录&gt;</code> 把演示、报告或研究项目独立管理。</p></div></div>
<div class="hc-step"><div class="hc-step-num">2</div><div><strong>创建页面</strong><p>落地页用 HTML 页面，幻灯片用 Canvas 页面，架构图用 Infinite 页面，论文用 Markdown 页面。</p></div></div>
<div class="hc-step"><div class="hc-step-num">3</div><div><strong>加入真实内容</strong><p>双击文本即可编辑；从块库添加 Markdown、代码、图片、形状、公式或组件。</p></div></div>
<div class="hc-step"><div class="hc-step-num">4</div><div><strong>让 Agent 加入</strong><p>Agent 通过 <code>hcanvas</code> 读取文档，并基于稳定 revision 写入 patch；人类编辑和 Agent 编辑共用同一份模型。</p></div></div>
<div class="hc-step"><div class="hc-step-num">5</div><div><strong>演示或导出</strong><p>全屏演示、从历史记录恢复 revision，或导出 PDF、PNG、PPTX、DOCX 交付。</p></div></div>

## 让 Agent 协作

给 Agent 文档上下文，并让它生成可审阅的小 patch。常用命令：

~~~bash
# 读取当前文档大纲
hcanvas read --format outline

# 创建新的 Canvas 文档
hcanvas docs create --title "研究同步" --preset canvas

# 基于已知 revision 应用审阅后的 patch
hcanvas apply --ops-file changes.json --base-revision 5 --actor my-agent
~~~

打开真实 Hcanvas 窗口、激活页面、打开设置或启动桌面应用：

~~~bash
hcanvas open "我的文档" --page page_intro
hcanvas open settings
hcanvas open app --project /path/to/project
~~~

多个窗口同时连接时，用 `--session <windowSessionId>` 选择目标窗口。`open app` 还支持 `--user-data-dir <目录>` 和 `--remote-debugging-port <端口>`，便于隔离启动和检查。

通过桌面端共用的设置服务读取和修改偏好：

~~~bash
hcanvas settings get
hcanvas settings get notebook.defaultKernel
hcanvas settings set appearance midnight
hcanvas settings set notebook.defaultKernel cpp
hcanvas settings set runtimes.python /path/to/python
hcanvas settings set notebook.outputCacheBytes 8388608
hcanvas settings set notebook.htmlExportIncludeOutputs false
~~~

主题可选 `warm`、`porcelain`、`sage`、`midnight`；内核可选 `python`、`cpp`、`octave`。运行时路径留空则恢复自动检测。主题修改会立即应用到已打开的窗口并持久保存。

安装可移植的 **Hcanvas Agent Skill**，让编码 Agent 自动发现这套工作流：

~~~bash
hcanvas skill install     # 写入 ~/.agents/skills/hcanvas/SKILL.md
~~~

会扫描 `.agents/skills` 的 Agent 在下一个会话即可发现该 skill。项目级副本用 `hcanvas skill install --project <目录>`（写入 `.agents/skills/hcanvas`）；其他技能目录用 `--dest <目录>`（例如 Claude Code 的 `~/.claude/skills/hcanvas`）。skill 从 `hcanvas context --json` 开始，要求写入前先读并用 `--base-revision`，新页面优先 `compose`，最后用 `lint` 验证；完整命令参考仍是 `hcanvas guide` 与 `hcanvas schema scene|ops|layout`，工作区示例在 `.hcanvas/CLI.md`。

需要稳定目标？打开页面 Inspector 复制**文档 CLI 命令**或**页面 CLI 命令**，或右键侧边栏中的页面（也支持多选页面/画布）使用同样的操作。双击**文档**列表中的文档可打开它并进入对应的页面目录，单击则只打开文档并停留在文档列表。命令自带 `--workspace`，直接连接正在运行的 Hcanvas 服务，不再复制 Target JSON。右键 Notebook 单元还会复制包含该单元的 `hcanvas agent tree --target ...` 上下文命令；文档/页面命令仍不携带 Target JSON，单元上下文命令只携带该单元的目标信息。

Agent 提案在 **提案** 面板中审阅：每张卡片显示操作摘要，**预览** 会展示页面/Notebook 单元修改前后的内容，反馈会附在提案上供 Agent 读取（`hcanvas proposal list`、`hcanvas proposal feedback`）。待决策提案保持展开以便处理，已接受或拒绝的提案默认折叠，可点击**显示详情**展开操作和反馈。用 **注释** 面板留下全文或页面级注释；未解决注释会进入 `hcanvas context`，也可通过 `hcanvas annotations` 管理。

<div class="hc-note"><strong>用 Agent 安装？</strong>让它阅读 README 的 <a href="https://github.com/DeconBear/hadamard#quick-start-with-ai-agents">Quick start with AI Agents</a> 部分。Windows 桌面安装包也会自动部署内置 CLI 与 Hcanvas Agent Skill；macOS/Linux 及 headless 场景用 <code>npm install -g hadamard-canvas</code> 提供 CLI。</div>

## Skills 面板与说明文档

左侧边栏的 **技能** tab 目前只扫描两个目录：全局 `~/.agents/skills` 与当前项目的 `.agents/skills`。每个条目显示用途，以及它是 model-invoked（description 会进入技能目录，完整 `SKILL.md` 按需加载）还是仅手动触发（`disable-model-invocation: true`）；展开后可看使用说明、依赖、来源（未知时不写）和路径。顶部 **Skills 搜索** 支持按名称、描述和范围过滤，显示每组匹配数量并可一键清空。每个 skill 还有 **查看文件** 按钮，打开整个 skill 目录浏览器：默认打开 `SKILL.md`，目录树包含所有子目录、隐藏文件、脚本、references 与 assets；图片显示预览，其他二进制文件显示元数据。`SKILL.md` 与 `references/*.md` 等 Markdown 文件默认以**可编辑富文本**渲染，可在富文本和源码之间切换，YAML frontmatter 单独保留源码编辑；点击 **保存** 或按 Ctrl+S 写回原文件，保存使用 SHA-256 基线哈希检查，若文件已在磁盘上被其他程序修改会拒绝覆盖并提示。非 Markdown 文件仍只读。右键技能卡片可选择 **删除技能**，确认后会永久删除对应的整个技能目录；只允许删除扫描到的普通目录，拒绝符号链接与越界路径，删除后自动刷新列表。浏览器内还有 **筛选文件** 输入框，会保留匹配文件及其父目录；过大的目录树与文本预览会显示截断提示。

Skills 面板提供两份 Notebook 格式说明文档：**全局 Skills 说明文档**（`doc_skillsguideglobal`）跨项目共享，保存在用户本地 Hcanvas 配置区；**项目 Skills 说明文档**（`doc_skillsguide`）分别保存在各工作区。两者都不出现在普通文档列表中。初稿只覆盖各自作用域内 skill 的用途、使用说明、示例、依赖和已知来源；后续刷新保留编辑内容并用缺漏统计提示未覆盖条目，不会自动覆盖文档。旧的混合文档会把全局单元迁移到共享文档，项目和自定义单元留在项目文档。Agent target 只有一个 **复制 Skills CLI** 按钮；复制出的 `hcanvas skills guide --workspace <工作区>` 会同时返回两份文档的摘要、各自 Skills、覆盖率和维护命令，`hcanvas skills list` 返回合并后的实时扫描。修改仍通过 `hcanvas read` / `hcanvas apply`，使用对应文档 ID 和 `--base-revision` 完成。

## Git 更改、分支与版本差异

当项目位于 Git worktree 中时，Hcanvas 会在左侧边栏新增 **Git** 区域，并在顶栏显示分支/未提交状态。Git 通过 Hcanvas 服务端调用系统 Git CLI，因此桌面窗口与 `hcanvas serve` 浏览器界面可用同一套面板。没有仓库时，**初始化 Git** 只创建仓库，不会自动 add 或 commit。

- **更改与提交** — 文件级 stage/unstage、discard、commit/amend。Ignore 会为文件、目录或后缀写入 `.gitignore` 规则。提交必须有非空 message；输入框附近有简短写作指南、仓库内规范文件链接（`CONTRIBUTING.md`、`AGENTS.md` 等）与最近提交示例。身份读取 Git 配置，缺失时提示并写入 `git config --local`。Hcanvas 文档 revision 继续自动保存，Git commit 始终显式触发，不会自动提交。
- **分支与合并** — 从 HEAD 或任一 ref 新建并切换分支，支持重命名、删除已合并分支，以及把另一个本地分支合并到当前分支。冲突文件出现在「更改」中，**编辑文件** 会在 Hcanvas 编辑器中打开冲突文件；**标记已解决** 后 **继续** 或 **中止** 完成或退出操作。
- **历史与比较** — History 绘制本地分支、远程分支和 tag 的连续提交图（可切只看当前分支），每次 200 条。点提交可选中并查看详情卡（提交信息、refs、作者、父提交）；卡片提供 **查看改动**（第一父提交差异）、**与工作区比较** 和 **复制 SHA**。↑↓ 键切换选择，Enter 或双击打开差异。分支 pill 可打开分支管理；也可比较任意两个 ref、撤销提交或把某个文件恢复到所选版本。
- **差异** — 默认统一行内 diff，可切并排。`.hcanvas/docs/*.json` 以页面/block/文本语义 diff 呈现，并可切换 Raw JSON；`.hnb.md` 额外提供渲染前后预览；图片显示前后对比；二进制只给元数据。大补丁先显示截断视图（1 MB / 2000 行），可「加载完整补丁」。
- **远程** — Fetch、Pull（merge，`--no-rebase`）与 Push。缺少 upstream 时选择 remote 并设置 `-u`；non-fast-forward 推送会被拒绝，不会静默 force push。凭据由系统 Git 的 credential helper / SSH agent 处理，Hcanvas 不保存 token；UI 中 remote 为只读。
- **CLI 与安全** — 同一组操作可通过 `hcanvas git status|log|compare|diff|stage|unstage|discard|commit|branch|merge|revert|continue|abort|fetch|pull|push|ignore|restore|init|identity|remotes` 使用；运行 `hcanvas git --help`。Git 写操作进入审计。Hcanvas 不提供 force push、`reset --hard`、rebase 或 cherry-pick；破坏性操作需要确认。仓库卡片还提供**删除仓库**：对话框显示准确根目录和历史丢失风险，并要求输入仓库名；`POST /api/git/delete` 会同时校验 `repoRoot` 与 `confirmation`。仅删除标准 `.git` 目录，项目文件和远端托管仓库保持完整；有进行中的操作时会阻止删除，链接 worktree 与 submodule 会拒绝并提示改用 CLI 处理。

## 与 Hadamard 互联

> **当前状态：**Agent 入口默认隐藏，先分别完善 Hcanvas 和 Hadamard。设置环境变量 `HCANVAS_AGENT_UI=1` 后，下面这些 Agent 按钮才会显示；连接代码和 Hadamard 设置页仍然保留。

Hcanvas 不再运行自己的 Agent。点击顶栏 **Agent ↗**、选区 **Agent ↗**、Notebook 的 Agent 操作，或 Library 中的 Agent action，会打开独立的 Hadamard 桌面应用。

- **未安装 Hadamard**：显示下载提示和 Releases 链接。
- **已安装但未运行**：通过 `hadamard://` 或检测到的可执行文件启动。
- **已连接**：Hadamard 会获得 `hcanvas_context`、`hcanvas_list`、`hcanvas_read`、`hcanvas_search`、`hcanvas_apply`、`hcanvas_notebook_read` 、`hcanvas_notebook_apply` 和 `hcanvas_annotations`。
- **上下文**：当前页面、选中的块/Notebook 单元和 Library prompt 会写入 Hcanvas 的本地 integration context；Hadamard 的 `hcanvas_context` 工具可直接读取。

两个应用通过 `~/.hadamard/integration/peers` 的本地 peer manifest 自动连接，不需要配对码或确认。Hcanvas 设置页的 **Hadamard integration** 会显示安装/运行/版本状态；Hadamard 设置页的 **Hcanvas** 会显示连接状态和工具说明。

写入仍使用 Hcanvas revision、页面内容 token 和 `.hnb.md` 文件 hash。Hadamard 审批通过后，Hcanvas 记录结构化审计，actor 为 `hadamard-agent`。CLI 的 `hcanvas agent tree/run` Worker Bridge、`hcanvas audit`、revision history 和 Advanced **Code** 保持不变。

~~~bash
hcanvas agent tree --pretty
hcanvas agent run --target <target> --file script.js
hcanvas audit list --action document.apply --limit 20
~~~

受管 Agent 后端仍保留给 CLI/API 兼容；它不再出现在 Hcanvas 桌面 UI 中。

每个被服务受理的 CLI、GUI、Agent、扩展和 Bridge 操作，都有结构化审计记录，包括来源、目标、request ID、revision、结果和错误元数据。本地 CLI 调用（包括离线命令和连接失败）另有独立、脱敏的生命周期记录。令牌、API Key、Prompt、代码、完整 Ops 和文档正文不会写入这些日志。

~~~bash
hcanvas audit list --source cli --limit 20
hcanvas audit show <operationId>
hcanvas audit local --limit 20
hcanvas audit export --out ./hcanvas-audit.jsonl --include-local
~~~

文档和 Notebook 内容仍保存在 `.hcanvas` 或项目中。活动 Agent Runtime 与审计 SQLite 状态位于用户本地 Hcanvas 配置目录，不放入云同步文档目录。需要可移植记录时使用 `audit export` 导出 JSONL；不要把活动 SQLite/WAL 文件直接复制为备份。

## 扩展与内核

Hcanvas 扩展是带 `manifest.json` 的 v2 包；内置 Notebook 和三个随应用提供的内核扩展会随安装包一起发布。从工作区的 **Extensions** 打开管理器，可以安装文件夹、按精确版本安装 npm 包、启用/禁用、授予信任或卸载：

~~~bash
hcanvas extension list
hcanvas extension install @hcanvas/kernel-python@0.1.0 --user
hcanvas extension install --folder ./my-extension --project
hcanvas extension install --tarball ./my-extension.tgz --project
hcanvas extension update @hcanvas/kernel-python@0.1.0 --user
hcanvas extension uninstall <extension-id> --user
hcanvas doctor
~~~

官方 `@hcanvas/*` 内核包的 NPM 分发仍是 **Preview**；稳定路径是随应用提供的 bundled 内核。用户级扩展位于你的 Hcanvas 数据根目录；项目级扩展位于 `.hcanvas/extensions/`。带进程能力的扩展（内核、sidecar、终端、工具）在 Restricted Mode 下默认禁用；信任工作区后仍需显式授予扩展信任。`hcanvas doctor` 会报告 Node、Python、g++、GNU Octave 与扩展兼容性。

## 离线组件包（.hcanvas-pack）

选中 SVG 块、透明 frame 或多选块后，检查器提供 **Export .hcanvas-pack**；右侧 **组件** 标签提供 **Import pack** 导入组件包。单个 JSON 包可包含一个或多个组件，保存 schema、版本、名称、作者、许可、标签、参数、预览和结构，不需要社区服务器。

- 左侧竖向工具栏的 **SVG** 按钮直接打开 SVG 组件选择器，点击即可插入内置或自定义组件；右侧 **组件** 标签列出当前文档中的 SVG 与组合容器，支持搜索、选择、复制、重命名、导出、删除和导入组件包。
- 组件支持类似文件夹的分类：**New folder** 创建文件夹并支持嵌套子文件夹，可直接拖拽组件或文件夹到目标文件夹，也可通过组件行的 **Move to folder** 菜单归类；文件夹可折叠、重命名和删除，删除文件夹只解除归类，不会删除画布上的组件。分类保存在页面数据中，跟随文档同步并支持撤销/重做。文件夹行提供 **⇩**（Export folder），会把该文件夹及子文件夹内的组件打包成一个 `.hcanvas-pack`，包内保留文件夹层级并在导入时恢复归类。
- 右侧 **组件** 标签提供 **This page / Component library** 切换：项目库与用户库分别持久化，支持保存当前选区或文件夹、整包导入、插入画布、导出、重命名、删除以及显式的版本切换。安装同 ID 的新版本不会自动覆盖当前激活版本，同版本不同内容会被拒绝。
- 组件库条目支持预览与参数试用：显示文件夹与组合结构、实时 SVG 预览、参数重置与错误提示；插入画布时可带试用参数值。选中组件实例后，检查器的 **Component parameters** 面板可修改参数并同步更新所有绑定 SVG 后代，**Reset parameters** 恢复默认值。
- 启用 `HCANVAS_AGENT_UI=1` 后，组件库提供 **Generate with Hadamard**：Hcanvas 将提示词与当前页面/选区引用作为 Hadamard composer draft 发送；Hadamard 通过受控工具 `hcanvas_component_draft` 提交完整 pack 或 `name + svg`。草稿经 Hcanvas 校验后只作为待审 **AI 组件草稿**显示，不会自动写入画布、覆盖组件库或发布；用户可在预览中试用参数后选择保存到项目/用户库、插入画布或丢弃；保存同 pack ID 的修订草稿时会自动创建下一补丁版本，不会与已有版本冲突。跨产品能力通过 `hcanvas.component-drafts.v1` 协议声明。
- 原子 SVG 保留源码、参数和样式；组合组件保留透明容器、嵌套 frameId、相对坐标和 z-order，安装后可整体移动，也可进入子组件单独编辑。
- 导入时重新生成内部 block ID 并重映射 frameId/绑定，避免与现有文档冲突；实例根节点保存组件 ID、版本和参数值。
- 内置和自定义 SVG 预设也可通过预设卡片上的下载按钮导出为同一种包；旧 `svg-presets.json` 不需要改写。
- 默认许可为 `LicenseRef-Proprietary`，导出时可自行指定 SPDX 或许可引用。包校验拒绝危险 SVG、非法结构、错误参数和缺失许可。
- 对应本地 API：`POST /api/component-pack/validate`、`/api/component-pack/export`、`/api/component-pack/import`、`/api/component-pack/from-preset`。导入要求 `baseRevision`，冲突不会覆盖其他修改。

## 设置

在桌面版中打开 **Project Hub → 设置**。设置保存在 Hcanvas 配置目录下的 `hcanvas-settings.json`。

- **运行时**：可选填 Python、GNU Octave、C++ 编译器（`g++`/`clang++`）的绝对路径。留空表示从 `PATH` 自动检测；Windows 上 Octave 还会检查卸载注册表。可用 **Test** 验证路径，或用 **Auto-detect all** 检测本机。修改只影响新内核会话，运行中的会话保持当前解释器。
- **通用**：界面语言（English/中文）与数据位置。修改数据位置后仍需重启桌面版。
- **外观**：界面样式——**暖纸**、**纯净**、**青瓷**或**暗夜**；选择后立即应用并保存。主窗口、同源 iframe、已打开的文件/Notebook/源码编辑器会同步切换，CodeMirror 的背景、文字和语法高亮使用对应主题色板；暗色模式同时提高页面标签和 SVG 预设缩略图的可读性。
- **Notebook**：新建 Notebook 页面的默认内核、`.hnb.md` 本地输出缓存预算，并可清理缓存输出。
- **更新**：立即检查更新、启动时自动检查、自动下载以及 stable/preview 通道。Stable 通道优先从站点清单 `https://www.deconbear.cn/hcanvas/latest.json` 读取版本，站点不可用时回退到 GitHub Releases；若清单仍停留在当前运行版本，会再检查一次 GitHub 以捕获尚未同步的发布；**Download page** 打开站点下载页。自动安装仅桌面安装包支持。自动下载优先使用清单里可选的 `feedBase`，否则从清单的下载链接推导 feed；当前页面链接到 GitHub Release 资产，若要让自动更新完全走本站，请在站点托管对应的 `latest.yml` 与安装包，并可在清单中声明 `feedBase`。CLI 用户通过安装包或 npm 更新。

`hcanvas doctor` 会读取同一套运行时设置，并显示运行时来自配置路径还是自动检测。
## Notebook

从 **Pages** 新建 Notebook 页面，或从 **Files** 打开 `.hnb.md` 文件。Markdown 在连续文档中直接编辑；选中文字按 **Ctrl/Cmd+B** / **Ctrl/Cmd+I** 加粗 / 斜体。输入或粘贴 `**粗体**` / `*斜体*` 后，单元格失焦时会转换为富文本。Agent 写入的正文可以直接是 Markdown，也可以放在 Markdown 代码围栏中；两者都会按 Markdown 渲染。独立公式（`$$……$$` 与斜杠菜单 **公式** 插入的块）居中显示，并使用 KaTeX HTML 渲染，矩阵和可伸缩括号会按内容正确撑开。SVG、HTML、画布 Figure 都有可见的删除按钮；右键 Figure 或 Notebook 单元也可以删除，选中 Figure 后可按 Delete/Backspace。代码单元通过已启用的内核扩展执行。Python 内核使用 Agg matplotlib 后端，`plt.show()` 会立即完成，生成的图会作为单元输出显示；Matplotlib 标签会优先使用系统已安装的中文字体（如 Microsoft YaHei、SimHei、Noto Sans CJK）。内核在最后一次执行后保留 5 分钟，然后自动释放；输出和变量会持久化，供下次运行使用。内核补全会随输入出现，也可用 **Ctrl+Space** 触发；按 **Tab** 接受选中的补全项。变量区分**初始值**与**当前值**：Initialize / Run all 应用初始值，普通运行发布当前值；共享变量可在 Python、C++、GNU Octave 内核之间流转。

代码单元头部的 **Add to canvas** 可将完整单元、仅源码或仅输出引用到 Canvas/Infinite 页面，也可新建 Infinite 页面。画布保存的是源 Notebook 与单元 ID 的引用，不是内容副本；重新运行源单元后，引用会读取最新结果。通过引用右上角的 **↗** 或 Inspector 的 **Open source cell** 可打开并定位源单元。源文件、页面或单元缺失时，引用会保留并显示诊断，恢复来源后可再次刷新。引用右上角的 **▶** 可直接运行源单元并写回结果，无需离开当前画布。Notebook 左侧的 **Outline** 可展开全部标题并点击导航；正文支持 `#` 快捷标题和 `/` 指令（包括表格、公式与可运行代码）。Notebook 中按 **Ctrl/Cmd+Shift+Enter** 运行全部单元。

`.hnb.md` 的输出缓存在本地 Hcanvas 配置中，Notebook 页面的输出保存在原生文档中。HTML 导出会内联当前可见输出（包括图片资源），可以在 Hcanvas 之外打开。不导入或导出 Jupyter `.ipynb` 文件。

当另一个窗口、CLI 或 Agent 删除正在打开的页面、文件或文档时，Hcanvas 会移除对应标签页、切换到剩余页面/文档，并停止被删除页面或文件拥有的内核。磁盘上被删掉的干净文件标签会在几秒内自动关闭；有未保存修改的编辑器标签会保留，便于另存副本。删除最后一个文档后工作区会保持为空，服务重启也不会重新生成示例文档。顶栏 **刷新** 会保存并重新挂载文件/自定义 viewer、重载当前画布文档，丢弃已在别处删除的页面；当前文档被删除时切换到下一个文档。右键任意打开的标签页，可以关闭当前标签页、关闭所有标签页，或关闭其他标签页。页面图片在切换页面时会保留已解码的图片元素，返回页面时不会重新加载。删除文档会先在 `deleted/` 写入持久删除标记，再直接 unlink 文档 JSON，而不是先重命名，避免同步盘把删除识别成移动。即使云盘写回旧 JSON，删除标记也会让文档保持隐藏，并阻止通过 Hcanvas 读取、保存或修改。云盘仍可能保留自己的云端副本，因此检测到常见同步目录（WPS 云盘、OneDrive、Dropbox、iCloud Drive 等）时，删除确认会说明如何同时清除云端副本。

## 0.1.34 新功能：组件库、AI 组件草稿与网站预览

- **可复用组件库** — 项目和用户组件库支持版本管理、实时预览与参数试用；插入后的组件实例可在 Inspector 中直接修改绑定参数或恢复默认值。
- **Hadamard AI 组件草稿** — 通过 Hadamard 生成并校验组件包或 SVG 草稿，预览和试用后由用户明确保存或插入；修改后的草稿会生成新的补丁版本，不覆盖已有版本。
- **界面内网站预览** — 通过「导出 → 网站预览」导出并启动只读网站，支持本机/局域网访问、自动端口、密码保护、复制地址、更新快照和停止服务，桌面版同样可用。
- **CLI 与工作区控制** — `hcanvas open` 可打开文档页面、设置或桌面应用，`hcanvas settings get/set` 可管理支持的首选项；全局与项目 Skills 说明文档拆分维护。
- **审阅与 Git 精修** — 已接受/拒绝的提议默认折叠；删除 Git 仓库需要精确确认，只删除本地标准 `.git` 元数据并保留项目文件。

## 0.1.33 新功能：组件包与 SVG 组件、离线组件文件夹、Skills 富文本、静态站点

- **SVG 组件与组合组件** — 左侧竖向工具栏新增独立 SVG 按钮，直接打开内置或自定义 SVG 组件库；右侧「组件」标签支持当前页组件搜索、选择、复制、重命名、导出和删除。
- **离线组件包** — 支持原子 SVG、透明 frame 组合、多选合成组件及整文件夹导出，`.hcanvas-pack` 保留参数、预览、许可、结构与文件夹层级，导入时自动重映射 ID 并还原分类。
- **Skills 富文本与文件管理** — `SKILL.md` 可在富文本/源码之间切换，保留 YAML frontmatter，支持应用内保存与右键删除技能。
- **静态站点** — 新增单文件或目录形式的只读静态站点导出、后台服务与密码访问保护。
- **界面与可靠性** — 新增编辑器主题同步与中性配色，修复插入菜单文字重叠、过期协作光标和右侧标签栏横向溢出，补齐组件文件夹撤销与 Agent 输出校验兼容。

## 0.1.32 新功能：Skills/Git 精修、mini rail 与更顺畅的项目打开

- **Skills 搜索与文件** — 可按名称、描述和范围过滤 skills，支持清空与无结果状态、分组匹配计数；skill 卡片保留完整名称和图标文件按钮；只读 skill 文件浏览器新增文件筛选，保留父目录并显示匹配计数与加载状态。
- **Git 精修** — Git 状态卡、更改分组、批量按钮、提交区和检查器统一使用 SVG 图标；历史行显示作者头像，查看改动、与工作区比较、复制 SHA 等操作保持就近可用。
- **Mini rail 侧栏** — 收起左侧栏后保留七个人口的紧凑图标条，带计数徽标、展开按钮、Ctrl+B 提示与平滑宽度过渡。
- **项目打开** — 项目窗口在首个工作区渲染前显示品牌加载页，不再闪空白工作区；打开文件所在位置会解析真实文件根目录并报告缺失路径；PDF 适应宽度操作提供明确反馈。

## 0.1.31 新功能：Git 工作区、skill 文件浏览与更清晰的历史

- **Hcanvas 内置 Git** — 新增 **Git** 侧栏与顶栏分支指示，提供文件级暂存、commit/amend、discard、ignore、分支创建/切换/重命名/删除、带冲突「继续/中止」的合并、revert、单文件恢复、任意 ref 或工作区比较，以及通过系统 Git CLI 的 fetch/pull/push。Diff 支持统一/并排、Hcanvas 文档语义 diff + Raw JSON、Notebook 渲染预览、图片前后对比与大 diff 截断；`hcanvas git` 提供同样的 CLI 操作和审计记录。Hcanvas 永不自动提交。
- **选择并查看提交** — History 绘制跨本地/远程分支与 tag 的连续提交图。点击提交查看信息、refs、作者与父提交，再用 **查看改动**、**与工作区比较** 或 **复制 SHA**；↑↓ 切换选择，Enter 或双击打开 diff。分支 pill 打开分支管理，比较默认从所选提交开始。
- **每个 skill 的全部文件** — Skills 面板的每个 skill 都有 **查看文件** 按钮，打开该 skill 目录的只读浏览器：默认选中 SKILL.md，目录树包含全部子目录、隐藏文件、脚本、references 与 assets，并支持文本原文、图片预览和二进制元数据。
- **验证工具** — 仓库新增项目级 `verify-hcanvas` skill，用于隔离启动、只读 doctor 与带证据的 Git Changes 驱动验证。

## 0.1.30 新功能：Agent Skill、桌面内置 CLI 与远程浏览器 UI

- **可移植 Agent Skill** — `hcanvas skill install` 会把 Hcanvas skill 写入 `~/.agents/skills/hcanvas`（也支持 `--project` 或 `--dest`）；npm 包和桌面安装包都会携带该 skill。新增 **Skills** 侧栏与独立的 **Skills guide**，列出全局/项目已安装的 skill、调用方式与使用覆盖。
- **桌面内置 CLI 与 skill（Windows）** — 安装包与更新会写入 `hcanvas`、`hadamard-canvas`、`hcanvas-desktop` 包装器并前置到用户 PATH，同步全局 skill，首次从 npm CLI 切换时显示一次性提示。Portable 版不受影响；卸载会清理包装器/PATH 但保留 skill。新增 `hcanvas --version`。
- **无头服务与远程浏览器 UI** — `hcanvas serve` 输出可达的 `urls` 和带 token 的 `accessUrls`，支持 `--open`；只要绑定非 loopback 或经反向代理的 Host 访问，就必须使用带 token 的 access URL（随后设置 HttpOnly cookie）。`--host 0.0.0.0` 的 `url` 仍是供 CLI/daemon 使用的 loopback 地址。浏览器模式新增明文 HTTP 剪贴板回退、Project Hub 启动命令指引与服务器路径复制。
- **npm 与桌面共用同一 CLI** — npm CLI 继续服务无头/CI、macOS/Linux 与无桌面场景，命令和版本与桌面内置 CLI 保持一致。

## 0.1.29 新功能：图解教程、后台任务与可靠缓存

- **图解教程** — 新增中文和英文教程，使用真实界面截图介绍项目、Markdown 富文本、选区注释、Notebook、后台任务和文件标签页。
- **文档工作流增强** — 支持选区笔记/待办、定时后台任务、增强表格、自定义模板，以及 CSV、Markdown 和 Notebook 的自动换行。
- **更可靠的缓存** — 外部文件、Notebook 或画布发生变化时会在后台校验并刷新干净页面；未变化时保留 DOM、滚动位置和画布相机。后台冲突恢复、未保存 viewer 和快速 HTML 编辑切换均有专门保护。
- **行为不变的精简** — 合并输入对话框、富块创建与异步提交、viewer 重建、画布视图状态和任务状态更新，减少重复实现。
- **视频验收与隐私** — 九组真实操作 MP4 覆盖主要功能并通过断言和解码检查；教程截图与生成器会隐藏本地工作区路径。

## 0.1.28 新功能：项目主页、安全删除与标签缓存

- **项目页作为首页** — 桌面版在未指定 `--project` 或 `--workspace` 启动时直接进入项目页；项目卡片仍在新窗口打开。显式传入参数时直接进入对应画布。
- **删除项目** — 项目卡片提供删除操作。必须输入完整项目名称才能确认；确认后会关闭该项目的窗口/服务，永久删除项目文件夹内的全部文件（画布数据、历史和普通文件），并把项目从列表中移除。删除失败时保留注册记录并显示错误，不会直接把记录删掉。
- **Revision diff 以标签页打开** — 历史列表保留在右侧；点击 revision 会在工作区标签页中打开只读预览、This edit / Vs current 对比和恢复操作，不再挤在侧栏中。
- **3 小时标签缓存** — 切换标签时不会重新加载文档或重新挂载 PDF、文件和 Notebook viewer；滚动位置、PDF 查看器状态、编辑器状态以及画布的缩放/平移都会保留。返回超过 3 小时未打开的标签时会检查版本并尽量保留视图；外部变更会刷新干净页面，未保存修改的文件和 Notebook 不会被缓存过期或外部删除丢弃。顶栏刷新仍会立即重新加载当前文件或 viewer。
- **更细的滚轮缩放** — 画布中标滚轮每格只做小幅缩放，并会向目标值平滑过渡，不会再一格跳很大一截；触控板或 Ctrl/Cmd+滚轮使用同一平滑路径，缩放步长单独调校。


## 0.1.27 新功能：与 Hadamard 互联

- **Hcanvas 不再内置 Agent** — 顶栏 **Agent ↗**、选区 **Agent ↗**、Notebook Agent 和 Library Agent actions 会打开独立的 Hadamard 桌面应用；Hcanvas 的 Agent 面板、Agent 窗口、Provider 设置和 `/agent` 入口已移除。
- **自动发现与连接** — 两个应用通过 `~/.hadamard/integration/peers` 的本地 peer manifest 自动连接，不需要配对码或确认。Windows 优先检测安装路径与 `hadamard://` 协议。
- **未安装提示** — 如果 Hadamard 未安装，Hcanvas 会显示下载提示；已安装则启动或聚焦现有 Hadamard 窗口。
- **Hadamard 获得 Hcanvas 工具** — 连接后，Hadamard Agent 自动获得 `hcanvas_context`、`hcanvas_list`、`hcanvas_read`、`hcanvas_search`、`hcanvas_apply`、`hcanvas_notebook_read` 、`hcanvas_notebook_apply` 和 `hcanvas_annotations`。写入使用 revision/page token，并由 Hcanvas 记录审计（actor: `hadamard-agent`）。
- **上下文交接** — 当前页面、选中的块/单元、Library prompt 会写入 Hcanvas 的本地 integration context，Hadamard 的 `hcanvas_context` 工具可直接读取。
- **保留 CLI 与审计** — `hcanvas agent tree/run` Worker Bridge、操作审计、revision history 和 Advanced Code 不变；受管 Agent 后端仅为 CLI/API 兼容保留，不再出现在桌面 UI。

0.1.26 的 Agent 面板/窗口/Provider 工作是过渡实现，已由 0.1.27 的 Hadamard 互联取代。

## 继续探索

- [Hcanvas 完整参考](./hadamard-canvas.md)——页面类型、块、CLI 协议、插件与存储
- [扩展开发](./hcanvas-extensions.md)——npm 包结构、版本规则、信任与发布
- [npm 上的 Hcanvas](https://www.npmjs.com/package/hadamard-canvas)
- [Hadamard Harness](./hadamard-harness.md)——独立最小 Agent 产品与完整 agent runtime
