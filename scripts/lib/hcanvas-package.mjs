/** Shared metadata for the independently published Hcanvas npm/desktop packages. */
export function buildHcanvasPackageJson(version) {
  return {
    name: 'hadamard-canvas',
    version,
    description: 'AI-native visual canvas and document workspace with CLI for agents',
    keywords: ['canvas', 'document', 'markdown', 'presentation', 'whiteboard', 'ai', 'agent', 'hadamard'],
    license: 'MIT',
    repository: { type: 'git', url: 'git+https://github.com/DeconBear/hadamard.git' },
    bugs: { url: 'https://github.com/DeconBear/hadamard/issues' },
    homepage: 'https://github.com/DeconBear/hadamard#readme',
    type: 'module',
    main: './dist/hcanvas-node/hcanvas/server.js',
    types: './dist/hcanvas-node/hcanvas/server.d.ts',
    bin: {
      hcanvas: './bin/hcanvas.js',
      'hcanvas-desktop': './bin/hcanvas-desktop.js',
      'hadamard-canvas': './bin/hcanvas.js',
    },
    files: ['.agents/skills/hcanvas', 'bin', 'dist', 'assets', 'README.md', 'CHANGELOG.md', 'hcanvas.version.json'],
    dependencies: {
      docx: '^9.15.1',
      'electron-updater': '^6.8.9',
      katex: '^0.16.47',
      marked: '^18.1.2',
      'node-html-parser': '^9.0.6',
      pptxgenjs: '^4.0.1',
      'puppeteer-core': '^25.16.0',
      undici: '^7.30.2',
      zod: '^4.1.12',
    },
    optionalDependencies: {
      electron: '^42.4.1',
      'node-pty': '^1.1.0',
    },
    engines: { node: '>=22.13.0' },
    publishConfig: { access: 'public' },
  };
}
