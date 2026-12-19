import { defineConfig } from 'vitepress';

const zhSidebar = [
  {
    text: '产品',
    items: [
      { text: 'Hadamard Harness：安装与开发', link: '/zh/hadamard-harness' },
      { text: 'Hcanvas 快速上手', link: '/zh/hcanvas' },
      { text: 'Hadamard Canvas 参考', link: '/zh/hadamard-canvas' },
    ],
  },
  {
    text: '中文教程',
    items: [
      { text: '教程首页', link: '/zh/README' },
      { text: '01 安装与快速开始', link: '/zh/01-setup-and-quickstart' },
      { text: '02 基础运行、流式输出与会话', link: '/zh/02-basic-run-stream-session' },
      { text: '03 工具、权限、Skills 与 MCP', link: '/zh/03-tools-permissions-mcp' },
      { text: '04 Agents、Swarm、Memory 与 Workspace', link: '/zh/04-agents-swarm-memory-workspace' },
      { text: '05 测试、排错与速查', link: '/zh/05-testing-troubleshooting-cheatsheet' },
      { text: '06 从 0 到 1 做完整 Clean Agent', link: '/zh/06-build-a-complete-clean-agent' },
      { text: '07 Workflow 编排', link: '/zh/07-workflow-orchestration' },
      { text: '附录 Bridge Runtime', link: '/zh/bridge-runtime' },
    ],
  },
];

const enSidebar = [
  {
    text: 'Products',
    items: [
      { text: 'Hadamard Harness: Installation and Development', link: '/en/hadamard-harness' },
      { text: 'Hcanvas Quickstart', link: '/en/hcanvas' },
      { text: 'Hadamard Canvas Reference', link: '/en/hadamard-canvas' },
    ],
  },
  {
    text: 'English Guide',
    items: [
      { text: 'Guide Home', link: '/en/README' },
      { text: '01 Setup and Quickstart', link: '/en/01-setup-and-quickstart' },
      { text: '02 Run, Stream, and Session Basics', link: '/en/02-basic-run-stream-session' },
      { text: '03 Tools, Permissions, Skills, and MCP', link: '/en/03-tools-permissions-skills-mcp' },
      { text: '04 Agents, Swarm, Memory, and Workspace', link: '/en/04-agents-swarm-memory-workspace' },
      { text: '05 Testing, Troubleshooting, and Cheatsheet', link: '/en/05-testing-troubleshooting-cheatsheet' },
      { text: '06 Build a Complete Clean Agent', link: '/en/06-build-a-complete-clean-agent' },
      { text: '07 Workflow Orchestration', link: '/en/07-workflow-orchestration' },
    ],
  },
];

const blogSidebar = [
  {
    text: 'Blog',
    items: [
      { text: 'Overview', link: '/blog/' },
      { text: 'Model Team & Agent Design Research', link: '/blog/model-team-agent-design' },
    ],
  },
];

const developerSidebar = [
  {
    text: 'Developer Reference',
    items: [
      { text: 'Repository Map', link: '/developer/repository-map' },
      { text: 'Overview', link: '/developer/README' },
      { text: 'Entry & Overview', link: '/developer/01-entry-and-overview' },
      { text: 'Config Pipeline', link: '/developer/02-config-pipeline' },
      { text: 'ReAct Loop', link: '/developer/03-react-loop' },
      { text: 'Agent Client', link: '/developer/04-agent-client' },
      { text: 'Session System', link: '/developer/05-session-system' },
      { text: 'Subagent System', link: '/developer/06-subagent-system' },
      { text: 'Tool System', link: '/developer/07-tool-system' },
      { text: 'Provider Layer', link: '/developer/08-provider-layer' },
      { text: 'Context Injection', link: '/developer/09-context-injection' },
      { text: 'Permissions', link: '/developer/10-permissions' },
      { text: 'Hooks System', link: '/developer/11-hooks-system' },
      { text: 'Memory & Dream', link: '/developer/12-memory-and-dream' },
      { text: 'Workflow Engine', link: '/developer/13-workflow-engine' },
      { text: 'Swarm System', link: '/developer/14-swarm-system' },
      { text: 'Workspace & Worktrees', link: '/developer/15-workspace-and-worktrees' },
      { text: 'MCP Integration', link: '/developer/16-mcp-integration' },
      { text: 'CLI & TUI', link: '/developer/17-cli-and-tui' },
      { text: 'Bridge SDK & Parity', link: '/developer/18-bridge-sdk-and-parity' },
      { text: 'Benchmark Harness', link: '/developer/19-benchmark-harness' },
      { text: 'Coupling & Sharp Edges', link: '/developer/20-coupling-and-sharp-edges' },
      { text: 'Model Team', link: '/developer/21-model-team' },
      { text: 'Tavily & Web Search', link: '/developer/22-tavily-and-search' }
    ],
  },
];

const zhDeveloperSidebar = [
  {
    text: '开发文档',
    items: [
      { text: '仓库地图', link: '/zh/developer/repository-map' },
      { text: '总览', link: '/zh/developer/README' },
      { text: '入口与总览', link: '/zh/developer/01-entry-and-overview' },
      { text: '配置管道', link: '/zh/developer/02-config-pipeline' },
      { text: 'ReAct 循环', link: '/zh/developer/03-react-loop' },
      { text: 'Agent 客户端', link: '/zh/developer/04-agent-client' },
      { text: '会话系统', link: '/zh/developer/05-session-system' },
      { text: '子代理系统', link: '/zh/developer/06-subagent-system' },
      { text: '工具系统', link: '/zh/developer/07-tool-system' },
      { text: 'Provider 层', link: '/zh/developer/08-provider-layer' },
      { text: '上下文注入', link: '/zh/developer/09-context-injection' },
      { text: '权限系统', link: '/zh/developer/10-permissions' },
      { text: '钩子系统', link: '/zh/developer/11-hooks-system' },
      { text: '记忆与梦境', link: '/zh/developer/12-memory-and-dream' },
      { text: '工作流引擎', link: '/zh/developer/13-workflow-engine' },
      { text: 'Swarm 系统', link: '/zh/developer/14-swarm-system' },
      { text: '工作区与 Worktree', link: '/zh/developer/15-workspace-and-worktrees' },
      { text: 'MCP 集成', link: '/zh/developer/16-mcp-integration' },
      { text: 'CLI 与 TUI', link: '/zh/developer/17-cli-and-tui' },
      { text: 'Bridge SDK 与兼容', link: '/zh/developer/18-bridge-sdk-and-parity' },
      { text: 'Benchmark 测试框架', link: '/zh/developer/19-benchmark-harness' },
      { text: '耦合与尖锐边缘', link: '/zh/developer/20-coupling-and-sharp-edges' },
      { text: 'Model Team 多模型协作', link: '/zh/developer/21-model-team' },
      { text: 'Tavily Search 与网络搜索', link: '/zh/developer/22-tavily-and-search' }
    ],
  },
];

export default defineConfig({
  title: 'Hadamard',
  description: 'Hadamard is a family of tools built around LLM harnesses: Hadamard Harness, Hadamard Canvas, and more.',
  base: '/hadamard/',
  cleanUrls: true,
  lastUpdated: true,
  themeConfig: {
    logo: '/favicon.svg',
    nav: [
      { text: 'Home', link: '/' },
      { text: 'English', link: '/en/README' },
      { text: '中文', link: '/zh/README' },
      { text: 'Hcanvas', link: '/en/hcanvas' },
      { text: 'Developer', link: '/developer/README' },
      { text: 'Blog', link: '/blog/' },
      { text: 'GitHub', link: 'https://github.com/DeconBear/hadamard' },
      { text: 'npm', link: 'https://www.npmjs.com/package/actoviq-agent-sdk' },
    ],
    socialLinks: [{ icon: 'github', link: 'https://github.com/DeconBear/hadamard' }],
    sidebar: {
      '/en/': enSidebar,
      '/zh/': zhSidebar,
      '/developer/': developerSidebar,
      '/zh/developer/': zhDeveloperSidebar,
      '/blog/': blogSidebar,
    },
    footer: {
      message: 'Released under the MIT License.',
      copyright: 'Copyright © 2026 deconbear',
    },
  },
  locales: {
    root: {
      label: 'English',
      lang: 'en',
      themeConfig: {
        nav: [
          { text: 'Home', link: '/' },
          { text: 'English Guide', link: '/en/README' },
          { text: '中文教程', link: '/zh/README' },
          { text: 'Hcanvas', link: '/en/hcanvas' },
          { text: 'Developer', link: '/developer/README' },
          { text: 'Blog', link: '/blog/' },
          { text: 'GitHub', link: 'https://github.com/DeconBear/hadamard' },
          { text: 'npm', link: 'https://www.npmjs.com/package/actoviq-agent-sdk' },
        ],
        sidebar: {
          '/en/': enSidebar,
          '/developer/': developerSidebar,
          '/blog/': blogSidebar,
        },
      },
    },
    zh: {
      label: '中文',
      lang: 'zh-CN',
      link: '/zh/',
      themeConfig: {
        nav: [
          { text: '首页', link: '/' },
          { text: 'English', link: '/en/README' },
          { text: '中文教程', link: '/zh/README' },
          { text: 'Hcanvas', link: '/zh/hcanvas' },
          { text: '开发文档', link: '/zh/developer/README' },
          { text: 'GitHub', link: 'https://github.com/DeconBear/hadamard' },
          { text: 'npm', link: 'https://www.npmjs.com/package/actoviq-agent-sdk' },
        ],
        sidebar: {
          '/zh/': zhSidebar,
          '/zh/developer/': zhDeveloperSidebar,
        },
      },
    },
  },
});