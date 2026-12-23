import { execFileSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';

const tempDirs: string[] = [];
afterEach(() => {
  for (const directory of tempDirs.splice(0)) rmSync(directory, { recursive: true, force: true });
});

function runChecker(sourceRoot: string): void {
  execFileSync(process.execPath, ['scripts/checks/check-product-boundaries.mjs', sourceRoot], {
    cwd: process.cwd(), encoding: 'utf8', stdio: 'pipe',
  });
}

const sharedRoots = [
  'core',
  'runtime-v2',
  'providers-v2',
  'storage-v2',
  'keyway',
  'integrations',
  'canvas',
] as const;

describe('Hadamard/Hcanvas/orchadama product boundaries', () => {
  it('passes the real source tree and documents the independent-development contract', () => {
    const output = execFileSync(process.execPath, ['scripts/checks/check-product-boundaries.mjs', 'src'], {
      cwd: process.cwd(), encoding: 'utf8',
    });
    expect(JSON.parse(output).passed).toBe(true);
    const agents = readFileSync(path.join(process.cwd(), 'AGENTS.md'), 'utf8');
    expect(agents).toContain('## Product Boundaries & Independent Development');
    expect(agents).toContain('**No product may import another product.**');
    expect(agents).toContain('`src/orchadama/**`');
    expect(agents).toContain('`src/integrations/` is the **only** cross-product channel');
  });

  it('rejects every direct product-import direction at any source depth', () => {
    const directions = [
      ['hadamard', 'hcanvas'],
      ['hadamard', 'orchadama'],
      ['hcanvas', 'hadamard'],
      ['hcanvas', 'orchadama'],
      ['orchadama', 'hadamard'],
      ['orchadama', 'hcanvas'],
    ] as const;
    for (const [owner, target] of directions) {
      const directory = mkdtempSync(path.join(os.tmpdir(), 'hadamard-product-boundary-'));
      tempDirs.push(directory);
      mkdirSync(path.join(directory, owner, 'nested'), { recursive: true });
      writeFileSync(
        path.join(directory, owner, 'nested', 'bad.ts'),
        `import value from '../../${target}/example.js';\n`,
      );
      expect(() => runChecker(directory), `${owner} -> ${target}`).toThrow();
    }
  });

  it('rejects type-only product imports through a path alias', () => {
    const directory = mkdtempSync(path.join(os.tmpdir(), 'hadamard-alias-boundary-'));
    tempDirs.push(directory);
    mkdirSync(path.join(directory, 'hadamard', 'nested'), { recursive: true });
    writeFileSync(
      path.join(directory, 'hadamard', 'nested', 'bad.ts'),
      "import type { Example } from '@/hcanvas/example.js';\n",
    );
    expect(() => runChecker(directory)).toThrow();
  });

  it('rejects shared-code imports of every product across all shared roots', () => {
    for (const sharedRoot of sharedRoots) {
      for (const product of ['hadamard', 'hcanvas', 'orchadama']) {
        const directory = mkdtempSync(path.join(os.tmpdir(), 'hadamard-shared-boundary-'));
        tempDirs.push(directory);
        mkdirSync(path.join(directory, sharedRoot), { recursive: true });
        writeFileSync(
          path.join(directory, sharedRoot, 'bad.ts'),
          `import value from '../${product}/example.js';\n`,
        );
        expect(() => runChecker(directory), `${sharedRoot} -> ${product}`).toThrow();
      }
    }
  });

  it('rejects shared code importing root compatibility facades', () => {
    const directory = mkdtempSync(path.join(os.tmpdir(), 'hadamard-facade-boundary-'));
    tempDirs.push(directory);
    mkdirSync(path.join(directory, 'runtime-v2'), { recursive: true });
    writeFileSync(path.join(directory, 'types.ts'), 'export interface Example {}\n');
    writeFileSync(path.join(directory, 'runtime-v2', 'bad.ts'), "import type { Example } from '../types.js';\n");
    expect(() => runChecker(directory)).toThrow();
  });

  it('rejects package-alias imports between products', () => {
    const cases = [
      ['hcanvas', 'actoviq-agent-sdk/core'],
      ['hcanvas', 'actoviq-agent-sdk'],
      ['hadamard', 'hadamard-canvas'],
      ['core', 'actoviq-agent-sdk'],
      ['integrations', 'hadamard-canvas'],
    ] as const;
    for (const [owner, specifier] of cases) {
      const directory = mkdtempSync(path.join(os.tmpdir(), 'hadamard-package-alias-boundary-'));
      tempDirs.push(directory);
      mkdirSync(path.join(directory, owner), { recursive: true });
      writeFileSync(
        path.join(directory, owner, 'bad.ts'),
        `import value from '${specifier}';\n`,
      );
      expect(() => runChecker(directory), `${owner} -> ${specifier}`).toThrow();
    }
  });

  it('keeps Hadamard, Hcanvas and orchadama build/package/release entry points independent', () => {
    const root = process.cwd();
    const read = (relative: string) => readFileSync(path.join(root, relative), 'utf8');
    const pkg = JSON.parse(read('package.json')) as {
      bin?: Record<string, string>;
      files?: string[];
      scripts?: Record<string, string>;
    };
    const buildScript = pkg.scripts?.build ?? '';
    expect(buildScript).not.toContain('build:hcanvas');
    expect(buildScript).not.toContain('build:orchadama');
    expect(pkg.scripts?.['build:hcanvas']).toContain('build-hcanvas.mjs');
    expect(pkg.scripts?.['typecheck:hcanvas']).toContain('tsconfig.hcanvas.json');
    expect(pkg.scripts?.['test:hcanvas']).toContain('vitest.hcanvas.config.ts');
    expect(pkg.scripts?.['typecheck:hadamard']).toContain('tsconfig.hadamard.json');
    expect(pkg.scripts?.['test:hadamard']).toContain('vitest.hadamard.config.ts');
    for (const product of ['hcanvas', 'hcanvas-desktop', 'orchadama']) {
      expect(pkg.bin?.[product], 'root package must not publish ' + product).toBeUndefined();
    }
    for (const excluded of ['!dist/hcanvas/**', '!dist/hcanvas-node/**', '!dist/orchadama/**']) {
      expect(pkg.files).toContain(excluded);
    }

    const hadamardBuildConfig = read('tsconfig.build.json');
    expect(hadamardBuildConfig).toContain('src/hcanvas');
    expect(hadamardBuildConfig).toContain('src/orchadama');
    const hcanvasConfig = read('tsconfig.hcanvas.json');
    expect(hcanvasConfig).toContain('src/hcanvas/**/*.ts');
    expect(hcanvasConfig).not.toContain('src/hadamard');
    expect(hcanvasConfig).not.toContain('src/orchadama');
    const hcanvasBuild = read('scripts/build/build-hcanvas.mjs');
    expect(hcanvasBuild).toContain('tsconfig.hcanvas.json');
    expect(hcanvasBuild).toContain("dist', 'hcanvas-node");
    expect(hcanvasBuild).not.toContain('src/hadamard');
    expect(hcanvasBuild).not.toContain("dist', 'src', 'hcanvas");

    const canvasPackage = read('scripts/build/build-canvas-package.mjs');
    expect(canvasPackage).toContain("npm run build:hcanvas");
    expect(canvasPackage).not.toMatch(/execSync\(['"]npm run build['"]/);
    expect(canvasPackage).toContain("'dist', 'hcanvas-node'");
    expect(canvasPackage).not.toContain("'dist', 'src', 'integrations'");
    const installer = read('scripts/build/build-hcanvas-installer.mjs');
    expect(installer).toContain("'run', 'build:hcanvas'");
    expect(installer).toContain('buildHcanvasPackageJson');
    expect(installer).toContain('directories.app=dist_electron/hcanvas-app');
    expect(installer).not.toContain('writeFileSync(packageFile');
    expect(installer).not.toContain('extraMetadata.version');
    const builder = read('electron-builder.hcanvas.yml');
    expect(builder).toContain('main: dist/hcanvas-node/hcanvas/electronMain.js');
    expect(builder).toContain('dist/hcanvas-node/**/*');
    expect(builder).not.toContain('- dist/**/*');
    expect(builder).not.toContain('- bin/**/*');

    for (const workflowPath of ['.github/workflows/hcanvas-verify.yml', '.github/workflows/publish-hcanvas-npm.yml']) {
      const workflow = read(workflowPath);
      expect(workflow, workflowPath).toContain('typecheck:hcanvas');
      expect(workflow, workflowPath).toContain('build:hcanvas');
      expect(workflow, workflowPath).not.toMatch(/npm run typecheck(?:\s|$)/);
      expect(workflow, workflowPath).not.toMatch(/npm run build(?:\s|$)/);
    }
    const verifyWorkflow = read('.github/workflows/hcanvas-verify.yml');
    expect(verifyWorkflow).toContain('test:hcanvas');
    expect(verifyWorkflow).not.toMatch(/npm run build(?:\s|$)/);
  });
});
