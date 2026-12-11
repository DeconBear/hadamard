---
title: Hcanvas 快速上手
description: 从下载到本地优先、Agent 原生的画布，只需要几分钟。
---

<div class="hc-hero">
  <div class="hc-kicker">Hadamard Canvas · v0.1.24</div>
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

桌面安装包只包含 Electron 应用。如果需要终端或 Agent 命令，请另外安装 CLI。

### CLI 与 Agent 命令

~~~bash
npm install -g hadamard-canvas
hcanvas desktop --workspace ~/.hcanvas
~~~

要求 Node.js 22.13+ 或 Node.js 24。交互界面统一运行在 Electron 桌面窗口：

~~~bash
hcanvas desktop --workspace ~/.hcanvas  # Electron 桌面窗口
~~~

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

需要稳定目标？打开页面 Inspector 复制**文档 CLI 命令**或**页面 CLI 命令**，或右键侧边栏中的页面（也支持多选页面/画布）使用同样的操作。命令自带 `--workspace`，直接连接正在运行的 Hcanvas 服务，不再复制 Target JSON。右键 Notebook 单元还会复制包含该单元的 `hcanvas agent tree --target ...` 上下文命令；文档/页面命令仍不携带 Target JSON，单元上下文命令只携带该单元的目标信息。

Agent 提案在 **提案** 面板中审阅：每张卡片显示操作摘要，**预览** 会展示页面/Notebook 单元修改前后的内容，反馈会附在提案上供 Agent 读取（`hcanvas proposal list`、`hcanvas proposal feedback`）。用 **注释** 面板留下全文或页面级注释；未解决注释会进入 `hcanvas context`，也可通过 `hcanvas annotations` 管理。

<div class="hc-note"><strong>用 Agent 安装？</strong>让它阅读 README 的 <a href="https://github.com/DeconBear/hadamard#quick-start-with-ai-agents">Quick start with AI Agents</a> 部分。桌面版和 CLI 是分开安装的：桌面安装包提供 GUI，<code>npm install -g hadamard-canvas</code> 提供 CLI 和桌面启动器。</div>

## 内置 Agent 任务与操作审计

点击顶栏的 **Agent ↗** 即可使用 Hcanvas 内置的受管 Agent，无需启动外部 CLI。可选择**当前页面**、**当前文档**、**工作区**，或已有选区。工作区 Scope 支持按需跨文档搜索，不会把所有文档一次性注入提示词。写入权限分为**只读**、**写入前询问**和**允许范围内编辑**。

任务具有持久 Session/Task/Run 记录。Agent 面板提供任务列表、运行分隔、流式回复、推理折叠、工具卡片、token/cost 用量和模型选择；**Enter** 发送，**Shift+Enter** 换行。审批卡片直接展示操作摘要和页面/块/Notebook 单元的前后差异，预览通过 Dry Run 生成，不修改文档；验收前可打开运行历史并跳转到修改的文档。写入使用当前 revision，以及页面内容 token 或 `.hnb.md` 文件 hash。Electron 在审批等待时重启，也可以恢复同一审批，避免重复写入。选区的 **Agent ↗** 创建自然语言草稿；**Code** 仍是独立的 Advanced Worker/JavaScript 通道。Library 中的 Agent actions 也会在同一个面板创建受管任务。

内置 Provider 可在 **Project Hub → 设置 → Agent Provider** 中直接配置。内置 DeepSeek、Kimi/Moonshot、GLM/智谱、MiniMax、Qwen/DashScope、Xiaomi MiMo 和 StepFun，也支持自定义 OpenAI-compatible endpoint。选择预设并填写 API Key 后，点击 **Save & load models** 自动拉取模型 ID 并选择推荐模型；无需手填模型名。拉取失败会显示真实错误，可输入模型 ID 后用 **Save manually** 降级保存。密钥按 Provider 与 endpoint 隔离，使用本地加密文件保存，设置 JSON 和 API 只暴露 SecretRef 与 `hasApiKey`，不回显明文。新配置用于新 Run，已有 Run 的 AgentSpec 不变。仍兼容 `HCANVAS_LLM_*`、工作区 `agent.json` 和 Hadamard/OpenAI 旧配置，不依赖外部 Agent Runtime。

桌面版的 Agent 在独立、可拖动、可缩放、可置顶窗口中打开，并记住位置和尺寸；该窗口只启动轻量 Agent shell，不加载画布编辑器、文件浏览器、插件或文档事件流。主窗口的选区、Library task 和任务列表可直接交给已打开的 Agent 窗口；窗口关闭后重新打开会恢复最近的受管任务。普通浏览器使用同一个浮层面板。模型下拉只显示当前 Provider 的模型，并可在新建 Run 前切换。

受管任务也可通过 CLI 诊断：

~~~bash
hcanvas agent tasks list --limit 20
hcanvas agent task show <taskId> --events --after-seq 0 --limit 100
hcanvas agent task cancel <taskId>
~~~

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

## 设置

在桌面版中打开 **Project Hub → 设置**。设置保存在 Hcanvas 配置目录下的 `hcanvas-settings.json`。

- **运行时**：可选填 Python、GNU Octave、C++ 编译器（`g++`/`clang++`）的绝对路径。留空表示从 `PATH` 自动检测；Windows 上 Octave 还会检查卸载注册表。可用 **Test** 验证路径，或用 **Auto-detect all** 检测本机。修改只影响新内核会话，运行中的会话保持当前解释器。
- **通用**：界面语言（English/中文）与数据位置。修改数据位置后仍需重启桌面版。
- **外观**：界面样式——**暖纸**、**纯净**、**青瓷**或**暗夜**；选择后立即应用并保存。
- **Notebook**：新建 Notebook 页面的默认内核、`.hnb.md` 本地输出缓存预算，并可清理缓存输出。
- **更新**：立即检查更新、启动时自动检查、自动下载以及 stable/preview 通道。Stable 通道优先从站点清单 `https://www.deconbear.cn/hcanvas/latest.json` 读取版本，站点不可用时回退到 GitHub Releases；若清单仍停留在当前运行版本，会再检查一次 GitHub 以捕获尚未同步的发布；**Download page** 打开站点下载页。自动安装仅桌面安装包支持。自动下载优先使用清单里可选的 `feedBase`，否则从清单的下载链接推导 feed；当前页面链接到 GitHub Release 资产，若要让自动更新完全走本站，请在站点托管对应的 `latest.yml` 与安装包，并可在清单中声明 `feedBase`。CLI 用户通过安装包或 npm 更新。

`hcanvas doctor` 会读取同一套运行时设置，并显示运行时来自配置路径还是自动检测。
## Notebook

从 **Pages** 新建 Notebook 页面，或从 **Files** 打开 `.hnb.md` 文件。Markdown 在连续文档中直接编辑；选中文字按 **Ctrl/Cmd+B** / **Ctrl/Cmd+I** 加粗 / 斜体。输入或粘贴 `**粗体**` / `*斜体*` 后，单元格失焦时会转换为富文本。Agent 写入的正文可以直接是 Markdown，也可以放在 Markdown 代码围栏中；两者都会按 Markdown 渲染。独立公式（`$$……$$` 与斜杠菜单 **公式** 插入的块）居中显示，并使用 KaTeX HTML 渲染，矩阵和可伸缩括号会按内容正确撑开。SVG、HTML、画布 Figure 都有可见的删除按钮；右键 Figure 或 Notebook 单元也可以删除，选中 Figure 后可按 Delete/Backspace。代码单元通过已启用的内核扩展执行。Python 内核使用 Agg matplotlib 后端，`plt.show()` 会立即完成，生成的图会作为单元输出显示；Matplotlib 标签会优先使用系统已安装的中文字体（如 Microsoft YaHei、SimHei、Noto Sans CJK）。内核在最后一次执行后保留 5 分钟，然后自动释放；输出和变量会持久化，供下次运行使用。内核补全会随输入出现，也可用 **Ctrl+Space** 触发；按 **Tab** 接受选中的补全项。变量区分**初始值**与**当前值**：Initialize / Run all 应用初始值，普通运行发布当前值；共享变量可在 Python、C++、GNU Octave 内核之间流转。

代码单元头部的 **Add to canvas** 可将完整单元、仅源码或仅输出引用到 Canvas/Infinite 页面，也可新建 Infinite 页面。画布保存的是源 Notebook 与单元 ID 的引用，不是内容副本；重新运行源单元后，引用会读取最新结果。通过引用右上角的 **↗** 或 Inspector 的 **Open source cell** 可打开并定位源单元。源文件、页面或单元缺失时，引用会保留并显示诊断，恢复来源后可再次刷新。引用右上角的 **▶** 可直接运行源单元并写回结果，无需离开当前画布。Notebook 左侧的 **Outline** 可展开全部标题并点击导航；正文支持 `#` 快捷标题和 `/` 指令（包括表格、公式与可运行代码）。Notebook 中按 **Ctrl/Cmd+Shift+Enter** 运行全部单元。

`.hnb.md` 的输出缓存在本地 Hcanvas 配置中，Notebook 页面的输出保存在原生文档中。HTML 导出会内联当前可见输出（包括图片资源），可以在 Hcanvas 之外打开。不导入或导出 Jupyter `.ipynb` 文件。

当另一个窗口、CLI 或 Agent 删除正在打开的页面、文件或文档时，Hcanvas 会移除对应标签页、切换到剩余页面/文档，并停止被删除页面或文件拥有的内核。磁盘上被删掉的干净文件标签会在几秒内自动关闭；有未保存修改的编辑器标签会保留，便于另存副本。删除最后一个文档后工作区会保持为空，服务重启也不会重新生成示例文档。顶栏 **刷新** 会保存并重新挂载文件/自定义 viewer、重载当前画布文档，丢弃已在别处删除的页面；当前文档被删除时切换到下一个文档。右键任意打开的标签页，可以关闭当前标签页、关闭所有标签页，或关闭其他标签页。页面图片在切换页面时会保留已解码的图片元素，返回页面时不会重新加载。删除文档会先在 `deleted/` 写入持久删除标记，再直接 unlink 文档 JSON，而不是先重命名，避免同步盘把删除识别成移动。即使云盘写回旧 JSON，删除标记也会让文档保持隐藏，并阻止通过 Hcanvas 读取、保存或修改。云盘仍可能保留自己的云端副本，因此检测到常见同步目录（WPS 云盘、OneDrive、Dropbox、iCloud Drive 等）时，删除确认会说明如何同时清除云端副本。

## 0.1.26 新功能

- **统一的 Agent 对话界面** — Hcanvas Agent 与 Harness 共享 Composer、工具卡、运行分歧和主题；支持 Enter 发送、Shift+Enter 换行、流式回复聚合、推理折叠、工具状态原地更新、任务列表、运行历史和 token/cost 用量。
- **审批可以直接看差异** — 审批卡展示操作摘要与页面/块/Notebook 单元的前后对比；预览仍是 Dry Run，不修改文档。验收前可在运行历史中打开修改的文档。
- **轻量 Agent 窗口** — 桌面 Agent 窗口改为独立的 `/agent` 入口，不再启动画布编辑器、文件浏览器、插件或文档事件流；画布选区、Library 任务和任务列表可以直接交给已打开的窗口。
- **任务状态与 Provider 修复** — 未配置 Provider 或模型解析失败不会再留下永久 `running` 的孤儿 Run；Review 只依据当前 Run，并覆盖 `notebook_apply`；Agent 状态迁移到独立 `agent.sqlite`。
- **DeepSeek / reasoning Provider** — Hcanvas 的 OpenAI-compatible Provider 显式开启 reasoning replay，DeepSeek Flash 等 reasoning 模型可以完成 "读取 → 工具结果 → 最终回答" 的多轮工具调用。
- **中文界面与验收** — 新增 Agent 文案的中文翻译；Hcanvas 全量浏览器 E2E、Agent 面板/窗口/桌面恢复 E2E、Harness 浏览器与桌面 E2E 全部通过。

本版本建立在 0.1.25 的并发编辑与 Harness 恢复能力之上，重点补齐 Hcanvas Agent 的可用性和状态一致性。

## 继续探索

- [Hcanvas 完整参考](./hadamard-canvas.md)——页面类型、块、CLI 协议、插件与存储
- [扩展开发](./hcanvas-extensions.md)——npm 包结构、版本规则、信任与发布
- [npm 上的 Hcanvas](https://www.npmjs.com/package/hadamard-canvas)
- [Hadamard Harness](./hadamard-harness.md)——独立最小 Agent 产品与完整 agent runtime
