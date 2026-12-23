import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'node',
    include: [
      'tests/hcanvas-*.spec.ts',
      'tests/canvas-connectors.spec.ts',
      'tests/canvas-layout.spec.ts',
      'tests/canvas-theme.spec.ts',
    ],
    setupFiles: ['tests/vitest.setup.ts'],
    fileParallelism: false,
    testTimeout: 15_000,
  },
});
