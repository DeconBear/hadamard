# 仓库地图

本页是 2026-12-19 重组后的仓库布局入口。规则与命令也可以参考
[AGENTS.md](https://github.com/DeconBear/hadamard/blob/main/AGENTS.md)、
[scripts/README.md](https://github.com/DeconBear/hadamard/blob/main/scripts/README.md)
和 [tests/e2e/README.md](https://github.com/DeconBear/hadamard/blob/main/tests/e2e/README.md)。

## 顶层布局

| 路径 | 职责 |
|---|---|
| `src/` | TypeScript 源码。`hadamard/` 是 Hadamard 产品（主 loop、ACP、GUI/TUI、provider 与 workflow），`hcanvas/` 是独立 Hcanvas 产品，`orchadama/` 是独立编排编辑器；`core/`（含通用事件 runtime、usage 契约与 provider wire 类型）、`runtime-v2/`、`providers-v2/`、`storage-v2/`、`keyway/`（仅 ports/vendor）、`integrations/`（peer 协议与 Hcanvas 契约）与 `canvas/`（中立 Excalidraw scene 与共享 Agent Chat theme）只放共享契约、协议与原语。 |
| `tests/` | Vitest 单元/集成测试（`*.spec.ts`）与 fixtures。产品 E2E 在 `tests/e2e/{hcanvas,orchadama,gui,tui,harness,interop}/`，共享 helper 在 `tests/e2e/shared/`。 |
| `scripts/` | 非产品辅助脚本：`build/`、`checks/`、`dev/`、`lib/`、`media/`、`release/`。`scripts/` 根目录不放可执行脚本，详见 `scripts/README.md`。 |
| `docs/` | 公开文档：`en/` 与 `zh/` 教程、`developer/` 英文架构参考、`zh/developer/` 中文架构参考、`adr/`、`blog/`、`assets/`、`.vitepress/`。 |
| `packaging/nsis/` | Windows 安装器 include（由 `build/nsis` 改名而来）。构建输出不放在这里。 |
| `packages/hadamard-canvas/`、`packages/orchadama/` | Hcanvas 与 orchadama npm 包的受版本控制元数据（`package.json`、README、CHANGELOG；orchadama 还在 `DSL.md` 保存 v1 DSL 规格）。目录内其余构建产物是生成物，已被忽略。 |
| `extensions/vscode/`、`plugins/dsh-project/`、`android/` | 各自带 manifest 与 lockfile 的独立扩展/应用项目。 |
| `etc/` | 仓库守卫与契约：`repo-layout.json`、`public-api.json`、`solid-boundaries.json`。 |
| `bench/`、`examples/`、`assets/`、`vendor/`、`bin/` | Benchmark、可运行示例、共享资源、vendored 运行时输入和 CLI 入口。 |
| `.agents/`、`.github/`、`.hadamard/` | 受版本控制的 agent skills、CI/发布工作流，以及仓库级 router/team/workflow 示例。 |

## 新内容应该放哪里

| 改动 | 位置 |
|---|---|
| Hadamard runtime、SDK、ACP、GUI/TUI/Harness 功能 | `src/hadamard/<area>/` 与对应 `tests/<area>*.spec.ts` |
| Hcanvas 功能或浏览器流程 | `src/hcanvas/`；浏览器 E2E 在 `tests/e2e/hcanvas/` |
| orchadama 画布、DSL、模拟器或浏览器流程 | `src/orchadama/`；浏览器 E2E 在 `tests/e2e/orchadama/` |
| 共享协议、provider 中立原语或跨产品接入 | `core/`、`runtime-v2/`、`providers-v2/`、`storage-v2/`、`keyway/`、`integrations/` 或 `canvas/`，仅限真正共享的契约；Hadamard 的 Hcanvas 工具在 `src/hadamard/integrations/`，旧设计画布在 `src/hadamard/canvas/`，依赖 Hadamard runtime 的 Keyway 适配器在 `src/hadamard/keyway/` |
| 其他 browser/desktop E2E | `tests/e2e/<product>/`，保持相对仓库根的三级目录深度 |
| 构建、图标、打包 helper | `scripts/build/` |
| 仓库/架构/API 检查 | `scripts/checks/` 与 `etc/` 基线 |
| 本地辅助、smoke runner、PTY 探测 | `scripts/dev/` |
| 截图、教程、视频捕获 | `scripts/media/` |
| 发布元数据或上游同步 | `scripts/release/` |
| 公开教程 | `docs/en/` 与 `docs/zh/` |
| 架构设计或决策记录 | `docs/developer/`、`docs/zh/developer/` 或 `docs/adr/` |
| 有时限的方案、审计、研究 | `plan/`（仅本地，被 Git 与 npm 忽略） |

## 常用命令

请在仓库根目录运行，保证相对路径与 npm scripts 一致。

| 命令 | 用途 |
|---|---|
| `npm run check:repo-layout` | 校验顶层布局、脚本位置与 npm script 的文件路径。 |
| `npm run typecheck` | 全仓 TypeScript 检查（不产出文件）。 |
| `npm run typecheck:hadamard` / `npm run typecheck:hcanvas` | 分产品 TypeScript 检查；Hcanvas 只检查自身与中立共享闭包。 |
| `npm test` | 完整 Vitest 单元/集成测试。 |
| `npm run test:hadamard` / `npm run test:hcanvas` | 分产品单元/集成测试；跨产品互操作测试文件为 `tests/interop-hcanvas-*.spec.ts`。 |
| `npm run build` | 清理并只构建 Hadamard SDK、GUI canvas 与 Harness。 |
| `npm run build:hcanvas` | 独立编译 Hcanvas 到 `dist/hcanvas-node` 并打包 UI 到 `dist/hcanvas`。 |
| `npm run architecture:check` | 源码循环依赖与 SOLID 边界检查。 |
| `npm run test:hcanvas:e2e` | 完整 Hcanvas 浏览器 E2E（131 条断言）。 |
| `npm run test:hcanvas:desktop:e2e` | Windows 桌面 shell、Notebook 与 PDF E2E。 |
| `npm run test:gui:e2e` / `npm run test:tui:e2e` / `npm run test:harness:e2e` | 其他产品 E2E 套件。 |
| `npm run docs:build` | 构建 VitePress 文档站。 |
| `npm run clean:local` | 默认只列出过时的本地根目录；加 `-- --apply` 后移动到 `plan/archive/local-root/`，不会删除。 |

## 仅本地与生成目录

以下目录被 Git 忽略，不能提交或打入 npm 包：

- `dist/`、`dist_electron/`、`build-artifacts/`、`coverage/`、`test-results/`、`playwright-report/`
- `plan/` — 私有工作区。活跃笔记留在 `plan/` 根目录；已完成方案在
  `plan/archive/plans/`，旧产物在 `plan/archive/legacy/`，日志/截图/实验在各自
  archive 目录。参见 `plan/README.md`。
- `node_modules/`、`.hcanvas/`、`.hadamard/screenshots/`、本地编辑器/工具缓存

不要在本仓库执行 `git clean -fdx`：它会删除 `plan/` 和本地 Hcanvas 状态。

## CI 强制执行的布局规则

`npm run check:repo-layout` 读取 `etc/repo-layout.json`，遇到以下情况会失败：

- 新的顶层受控文件/目录不在允许列表中；
- 生成/本地目录被跟踪；
- 可执行脚本直接放在 `scripts/` 根目录或未知子目录中；
- 浏览器 E2E 仍留在 `scripts/verify-*.mjs`；
- npm script 指向不存在的文件；
- 工作树根目录出现未登记的本地目录。

如果确实需要新增顶层目录，必须在同一改动中说明其归属并加入
`etc/repo-layout.json`。一般新增内容请使用现有分区。

## 本次暂缓处理

本次聚焦边界与入口。`tests/` 下 533 个单元/集成测试仍保持平铺，
`src/hcanvas/client/main.ts` 等大文件也尚未拆分。后续可以逐步把单元测试
迁入 `tests/unit/<domain>/` 并拆分过大模块，但不应改动已发布的包入口。
