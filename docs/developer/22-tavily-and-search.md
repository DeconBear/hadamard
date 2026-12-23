# 22 — Web Search and Fetch

Hadamard exposes a single built-in `WebSearch` tool and a `WebFetch` tool (`src/hadamard/tools/hadamardWebTools.ts`). Search prefers the active model provider's native web capability; Tavily and Exa are optional internal fallbacks implemented in `src/hadamard/search/providerWeb.ts` and `src/hadamard/search/webSearchSettings.ts`.

## WebSearch priority chain

```text
WebSearch execution order:
  1. Provider-native search
     - DeepSeek Search API (/v1/tools/search)
     - Anthropic / MiniMax server web_search tools (/anthropic/v1/messages, Responses)
     - OpenAI Responses web_search
  2. Tavily (enabled with a configured key in Customize > Tools)
  3. Exa (enabled with a configured key in Customize > Tools)
  4. DuckDuckGo JSON API
  5. DuckDuckGo HTML fallback
```

`WebFetch` prefers the provider-native fetch capability (for example DeepSeek Fetch API `/v1/tools/fetch`) and falls back to a regular HTTP fetch when unavailable.

Native tool injection into the main request is limited to endpoints known to support it: official Anthropic hosts, Anthropic-compatible endpoints with an `/anthropic` path, and DeepSeek Chat Completions (`deepseek_web_search` for `deepseek-flash*` models). Custom gateways are never injected with unknown tools; tool-level fallbacks still apply.

## Configuring Tavily / Exa

Open **Customize → Tools → Web search** in the desktop app:

- Independent switches enable Tavily or Exa.
- API keys can be stored in `~/.hadamard/settings.json` under `webSearch.tavily` / `webSearch.exa`, or supplied by environment variables (`TAVILY_API_KEY`, `EXA_API_KEY`) or local config files (`~/.tavily/config.json`, `~/.exa/config.json`).
- The UI only reports whether a credential exists and its source, never the secret itself.
- Legacy `managedPlugins.tavily` / `managedPlugins.exa` settings migrate to `webSearch` on read/write.

## Relationship to the previous design

- Standalone `TavilySearch` / `ExaSearch` tools and their managed plugins were removed; search is unified behind `WebSearch`.
- The bundled `tavily` skill was replaced by `web-search`, which guides the agent to use `WebSearch` / `WebFetch` and cite sources.
- The SDK can adjust the fallback order with `createHadamardWebTools({ fallbacks })` or the `webSearchFallbacks` option; the default order is Tavily → Exa → DuckDuckGo.
