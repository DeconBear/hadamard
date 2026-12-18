import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import path from 'node:path';

export interface WindowsAppDetection {
  supported: boolean;
  installed: boolean;
  path?: string;
  protocol?: string;
  version?: string;
}

const REG = process.env.SystemRoot
  ? path.join(process.env.SystemRoot, 'System32', 'reg.exe')
  : 'reg.exe';

function reg(args: string[]): string | null {
  try {
    return execFileSync(REG, args, { encoding: 'utf8', windowsHide: true, timeout: 2500 });
  } catch {
    return null;
  }
}

function regDefault(output: string | null): string | undefined {
  if (!output) return undefined;
  const match = /^\s+REG_[A-Z_]+\s+(.*)$/imu.exec(output);
  return match?.[1]?.trim() || undefined;
}

function executableFromCommand(command: string | undefined): string | undefined {
  if (!command) return undefined;
  const quoted = /^"([^"]+\.exe)"/iu.exec(command)?.[1];
  if (quoted) return quoted;
  const bare = /^([^\s]+\.exe)/iu.exec(command)?.[1];
  return bare;
}

function protocolExecutable(protocol: string): { path?: string; command?: string } | null {
  const roots = ['HKCU\\Software\\Classes', 'HKLM\\Software\\Classes'];
  for (const root of roots) {
    const key = root + '\\' + protocol + '\\shell\\open\\command';
    const output = reg(['query', key, '/ve']);
    const command = regDefault(output);
    if (command) return { command, path: executableFromCommand(command) };
  }
  return null;
}

function appPathExecutable(exeName: string): string | undefined {
  const roots = [
    'HKLM\\Software\\Microsoft\\Windows\\CurrentVersion\\App Paths',
    'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\App Paths',
    'HKLM\\Software\\WOW6432Node\\Microsoft\\Windows\\CurrentVersion\\App Paths',
  ];
  for (const root of roots) {
    const output = reg(['query', root + '\\' + exeName, '/ve']);
    const value = regDefault(output);
    if (value && existsSync(value)) return value;
  }
  return undefined;
}

function knownInstallPaths(exeNames: readonly string[], installDirs: readonly string[]): string | undefined {
  const roots = [process.env.LOCALAPPDATA, process.env.PROGRAMFILES, process.env['PROGRAMFILES(X86)']].filter((value): value is string => Boolean(value));
  for (const root of roots) {
    for (const dir of installDirs) {
      for (const exe of exeNames) {
        const candidate = path.join(root, dir, exe);
        if (existsSync(candidate)) return candidate;
      }
    }
  }
  return undefined;
}

export function detectWindowsApp(options: {
  exeNames: readonly string[];
  installDirs: readonly string[];
  protocol: string;
  displayName?: string;
}): WindowsAppDetection {
  if (process.platform !== 'win32') return { supported: false, installed: false };
  if (process.env.HADAMARD_DISABLE_APP_DETECTION === '1') return { supported: true, installed: false };
  const protocol = protocolExecutable(options.protocol);
  const fromAppPath = options.exeNames.map(appPathExecutable).find(Boolean);
  const fromKnown = knownInstallPaths(options.exeNames, options.installDirs);
  const executable = protocol?.path || fromAppPath || fromKnown;
  if (!executable) {
    return {
      supported: true,
      installed: false,
      ...(protocol?.path ? { protocol: options.protocol } : {}),
    };
  }
  return {
    supported: true,
    installed: true,
    path: executable,
    ...(protocol?.command ? { protocol: options.protocol } : {}),
  };
}

export const HADAMARD_WINDOWS_APP = {
  exeNames: ['Hadamard.exe'],
  installDirs: ['Hadamard', path.join('Programs', 'Hadamard')],
  protocol: 'hadamard',
  downloadUrl: 'https://github.com/DeconBear/hadamard/releases',
} as const;

export const HCANVAS_WINDOWS_APP = {
  exeNames: ['HadamardCanvas.exe', 'Hadamard Canvas.exe'],
  installDirs: ['Hadamard Canvas', 'HadamardCanvas', path.join('Programs', 'Hadamard Canvas'), path.join('Programs', 'HadamardCanvas')],
  protocol: 'hcanvas',
  downloadUrl: 'https://github.com/DeconBear/hadamard/releases',
} as const;

function envOverride(envName: string): WindowsAppDetection | null {
  const override = process.env[envName]?.trim();
  if (!override || !existsSync(override)) return null;
  return { supported: true, installed: true, path: override };
}

export function detectHadamardWindows(): WindowsAppDetection {
  if (process.env.HADAMARD_DISABLE_APP_DETECTION === '1') return { supported: true, installed: false };
  return envOverride('HADAMARD_APP_PATH') ?? detectWindowsApp(HADAMARD_WINDOWS_APP);
}

export function detectHcanvasWindows(): WindowsAppDetection {
  if (process.env.HADAMARD_DISABLE_APP_DETECTION === '1') return { supported: true, installed: false };
  return envOverride('HCANVAS_APP_PATH') ?? detectWindowsApp(HCANVAS_WINDOWS_APP);
}
