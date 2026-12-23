# 22 — 网络搜索与抓取

Hadamard 只暴露一个内置的 `WebSearch` 工具和一个 `WebFetch` 工具（`src/hadamard/tools/hadamardWebTools.ts`）。搜索优先使用当前模型 Provider 的原生联网能力，Tavily 与 Exa 是可选的内部后备，由 `src/hadamard/search/providerWeb.ts` 与 `src/hadamard/search/webSearchSettings.ts` 实现。

## WebSearch 优先级链

```text
WebSearch 执行顺序:
  1. Provider 原生搜索
     - DeepSeek Search API (/v1/tools/search)
     - Anthropic / MiniMax server web_search 工具（/anthropic/v1/messages、Responses）
     - OpenAI Responses web_search
  2. Tavily（Customize > Tools 中启用且已配置 key）
  3. Exa（Customize > Tools 中启用且已配置 key）
  4. DuckDuckGo JSON API
  5. DuckDuckGo HTML 兜底
```

`WebFetch` 优先调用 Provider 原生抓取能力（例如 DeepSeek Fetch API `/v1/tools/fetch`），不可用时回退到普通 HTTP 抓取。

主请求上的原生工具注入只发生在可以确认支持的服务地址：Anthropic 官方 host、带 `/anthropic` 路径的 Anthropic 兼容端点和 DeepSeek Chat Completions（`deepseek_web_search`，面向 `deepseek-flash*` 模型）。自定义网关不会被注入未知工具；工具级后备仍可使用。

## 配置 Tavily / Exa

打开桌面应用 **Customize → Tools → Web search**：

- 开关可分别启用 Tavily 或 Exa。
- API key 可直接填写在设置里，配置保存在 `~/.hadamard/settings.json` 的 `webSearch.tavily` / `webSearch.exa`；也可来自环境变量（`TAVILY_API_KEY`、`EXA_API_KEY`）或本地配置（`~/.tavily/config.json`、`~/.exa/config.json`）。
- 界面只显示凭据是否存在及来源，不显示密钥本身。
- 旧版 `managedPlugins.tavily` / `managedPlugins.exa` 设置会在读写时迁移到 `webSearch` 并清除。

## 与旧版的关系

- 独立工具 `TavilySearch` / `ExaSearch` 以及对应的托管插件已移除；搜索统一走 `WebSearch`。
- bundled skill 由 `tavily` 改为 `web-search`，引导 Agent 使用 `WebSearch` / `WebFetch` 并引用来源。
- SDK 可通过 `createHadamardWebTools({ fallbacks })` 或 `webSearchFallbacks` 选项控制后备顺序，默认顺序为 Tavily → Exa → DuckDuckGo。
