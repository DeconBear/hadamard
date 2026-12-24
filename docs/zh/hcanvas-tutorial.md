---
title: "Hcanvas 图解教程：从项目到自动化文档"
description: "通过真实界面截图，学习项目、Markdown、Notebook、注释、后台任务与文件缓存。"
---

# Hcanvas 图解教程

本教程用一个“智能硬件设计评审”的例子，带你从创建项目走到自动更新文档。你不需要先了解 Agent；大部分工作都可以直接在界面里完成。

你将学会：

- 独立管理项目窗口和画布窗口。
- 编辑 Markdown 富文本、表格、图片和代码块。
- 用笔记和待办进行评审。
- 运行 Notebook，并创建后台抓取任务。
- 管理文本、CSV 文件以及打开的标签页。

## 1. 项目与画布是独立窗口

启动 Hcanvas 后会进入项目页。你可以搜索、收藏项目，或从文件夹新建项目。点击项目卡片会在新窗口打开对应画布，项目页本身可以继续保留。

画布顶栏的 **项目** 按钮也会打开独立项目窗口，不会替换当前画布。项目首页没有“返回画布”按钮，因为两个窗口本来就是平行的。

![项目页与独立项目管理](<../assets/hcanvas/tutorial/project-home.png>)

建议按项目类型分别建目录，例如 `hardware-review/`。文档、Notebook、历史和资源会保存在对应项目的数据目录中。

## 2. 用 Markdown 完成评审文档

从 **Pages → New page → Markdown · A4** 创建文档。正文支持直接编辑，输入 `/` 可以插入常用块。

![Markdown 富文本编辑器](<../assets/hcanvas/tutorial/markdown-editor.png>)

### 常用操作

| 操作 | 用法 |
| --- | --- |
| 标题、列表、任务 | 输入 `#`、`-`、`1.`，或从 `/` 菜单选择 |
| 勾选任务 | 点击复选框，状态会保存为 `[x]` / `[ ]` |
| 链接、图片、附件、视频 | 从 `/` 选择对应命令，可填 URL，也可上传本地文件 |
| 分栏 | 选择“分栏”，支持 2–4 栏，每栏可独立编辑 |
| 模板 | 插入会议、项目或研究模板；点击“保存为模板”可复用自己的模板 |
| 子文档 | 输入另一个文档的 `doc_…` ID，点击即可跳转 |
| 同步块 | 使用相同同步组 ID 的块会共享内容 |

### 表格和代码块

增强表格支持新增/删除行列、筛选和按列排序。表头和单元格都可直接编辑，筛选状态不会写进 Markdown。

代码块右上角的 **↵** 用于切换自动换行。开启时长行在可视区域内折行；关闭后恢复横向滚动。每个代码块的换行选择都会保存。

## 3. 用笔记和待办做评审

选中一段正文后，点击出现的 **＋注释**，即可在原文旁输入内容。可以选择两种类型：

- **笔记**：记录背景、疑问和讨论结论。
- **待办**：需要后续完成的事项。

![选区笔记、待办和已完成区域](<../assets/hcanvas/tutorial/annotations.png>)

右侧“注释”面板保留原文摘录和目标页面。已有注释可以直接编辑；待办完成后会移动到可折叠的 **已完成** 区域，也可以重开。

如果正在使用 Agent，可以通过 `hcanvas annotations` 或 `hcanvas_annotations` 添加、编辑、完成和重开注释。

## 4. Notebook：正文、代码和输出在一起

打开 `.hnb.md` 文件，或新建 Notebook 页面。Markdown 单元用于说明，代码单元用于计算，输出与源码保存在同一工作流中。

![Notebook 正文与代码单元](<../assets/hcanvas/tutorial/notebook.png>)

常用入口：

- **Run all / Run options**：运行全部或部分单元。
- **+ Code / + Markdown / + Note**：添加单元。
- **Outline**：按标题导航长文档。
- **↵**：切换代码单元的自动换行，偏好按单元保存。
- **Add to canvas**：把单元或输出引用到画布，而不是复制内容。

Notebook 的普通执行适合交互分析。需要持续运行时，请使用下一节的 **Jobs**，不要让一个代码单元无限循环。

## 5. 后台定时抓取与自动写入

点击 Notebook 顶部的 **Jobs**，可以创建和管理后台任务。

![后台任务管理与运行历史](<../assets/hcanvas/tutorial/background-jobs.png>)

一个公告监控任务可以这样配置：

- **URL**：公告页面或 JSON API。
- **执行间隔**：例如 300 秒。
- **响应格式**：文本/HTML 或 JSON；JSON 可填写 `data.message` 这样的 JSONPath。
- **目标文档/页面**：抓取结果写到哪个文档。
- **写入方式**：变更时追加，或替换标记区域。

任务支持手动执行、启停、删除和最近运行记录。内容哈希相同就不会产生新的 Revision；只有网站内容变化时才更新文档。

> 本版任务在 **Hcanvas 运行期间**持续执行，不包含 Windows 开机自启。私网地址需要显式允许；外部 HTML 会转义为纯文本。请遵守目标网站的访问规则和频率限制。

也可以通过 CLI 管理：

~~~bash
hcanvas jobs list
hcanvas jobs add --url https://example.com/api/news --doc doc_xxx --page page_xxx --format json --json-path data.message --interval 300
hcanvas jobs run job_xxx
hcanvas jobs disable job_xxx
hcanvas jobs enable job_xxx
~~~

通常直接使用上面的 **Jobs** 界面创建即可。命令行中，`jobs add --url` 始终是要抓取的目标网址，不是 Hcanvas 服务地址；如需显式指定服务地址，使用 `--service-url`（服务 token 仍用 `--token`）。其他命令中的 `--url` 仍保留为服务地址别名。

## 6. 文本、CSV 与标签页

文本、CSV 和代码文件的顶部同样提供 **↵** 按钮，只显示符号，不占用额外文字空间。切换偏好按文件保存。

![CSV 文件与自动换行控制](<../assets/hcanvas/tutorial/files-and-tabs.png>)

## 7. 页面缓存与状态恢复

Hcanvas 的标签页会尽量保留你离开时的状态：

- 切换文件、Notebook、PDF、Revision diff 或画布标签时，保留滚动位置、PDF 状态、编辑器状态和画布缩放/平移。
- 返回标签时会校验磁盘/文档版本；内容没有变化就继续复用现有 DOM、编辑器、撤销记录和滚动位置，有变化且页面干净时才刷新。
- 超过 3 小时未打开的标签会在返回时进行版本检查并保留视图状态；这不是定时清空标签，也不是无条件重建。
- 有未保存修改的文件或 Notebook 标签不会因为缓存过期或外部删除而被丢弃，冲突恢复入口会继续保留。
- 外部文件变化会与编辑器内容比较，发生冲突时由你选择重新加载、覆盖或另存，不会静默覆盖未保存修改。
- 顶栏 **刷新** 可立即重新加载当前文件或文档。
- 右键标签页可以关闭当前、全部或其他标签；关闭标签不等于删除页面或文件。

如果磁盘上的文件已被删除，干净文件标签会自动关闭；有未保存修改的标签会保留，方便另存副本。

## 8. 常用 CLI 速查

~~~bash
# 文档与修订
hcanvas read --format outline
hcanvas apply --ops-file changes.json --base-revision 5 --actor my-agent

# 注释
hcanvas annotations list
hcanvas annotations add --text "复核脉冲功率" --kind todo --selection "TVS 钳位"

# 后台任务
hcanvas jobs list
hcanvas jobs run job_xxx

# 历史与审计
hcanvas audit list --limit 20
~~~

## 继续阅读

- [Hcanvas 快速上手](./hcanvas.md)：安装、页面类型、设置与完整功能参考。
- [Hcanvas 完整参考](./hadamard-canvas.md)：CLI、数据模型和存储细节。
- [扩展开发](./hcanvas-extensions.md)：内核与扩展包。
