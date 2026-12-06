import { existsSync } from 'node:fs';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';

export interface HcWorkspaceInfo {
  workspace: string;
  project: string | null;
  guidePath: string;
  initialized: boolean;
}

export function projectWorkspaceDir(projectDir: string): string {
  return path.join(path.resolve(projectDir), '.hcanvas');
}

/** Detect common desktop sync roots so deletion can explain cloud-restore risk. */
export function cloudSyncFolder(root: string): string | null {
  const normalized = path.resolve(root).replace(/\\/g, '/');
  if (/\/Library\/Mobile Documents\/com~apple~CloudDocs(?:\/|$)/i.test(normalized)) return 'iCloud Drive';
  const cloudStorage = /\/Library\/CloudStorage\/(OneDrive[^/]*|GoogleDrive[^/]*|Dropbox|Box|pCloud|MEGA)(?:\/|$)/i.exec(normalized);
  if (cloudStorage) {
    const provider = cloudStorage[1]!.toLowerCase();
    if (provider.startsWith('onedrive')) return 'OneDrive';
    if (provider.startsWith('googledrive')) return 'Google Drive';
    if (provider === 'dropbox') return 'Dropbox';
    if (provider === 'pcloud') return 'pCloud';
    if (provider === 'mega') return 'MEGA';
    return 'Box Sync';
  }
  const segments = normalized.split('/').filter(Boolean);
  const matches: Array<[RegExp, string]> = [
    [/^WPS(?:\s*Cloud(?:\s*Files?)?|\s*Drive|云盘|网盘)?$/i, 'WPS Cloud Drive'],
    [/^WPSCloud$/i, 'WPS Cloud Drive'],
    [/^WPSDrive$/i, 'WPS Cloud Drive'],
    [/^OneDrive(?:\s*-\s*.+)?$/i, 'OneDrive'],
    [/^Dropbox$/i, 'Dropbox'],
    [/^Google\s*Drive$/i, 'Google Drive'],
    [/^GoogleDrive$/i, 'Google Drive'],
    [/^iCloud\s*Drive$/i, 'iCloud Drive'],
    [/^(?:Nutstore|坚果云)$/i, 'Nutstore'],
    [/^(?:BaiduNetdisk|百度网盘)$/i, 'Baidu Netdisk'],
    [/^(?:Aliyun\s*Drive|阿里云盘)$/i, 'Aliyun Drive'],
    [/^(?:WeDrive|微云)$/i, 'WeDrive'],
    [/^(?:Nextcloud|ownCloud)$/i, 'Nextcloud/ownCloud'],
    [/^Synology\s*Drive$/i, 'Synology Drive'],
    [/^Box(?:\s*Sync)?$/i, 'Box Sync'],
    [/^pCloud(?:Drive)?$/i, 'pCloud'],
    [/^(?:MEGAsync|MEGA)$/i, 'MEGA'],
  ];
  for (const segment of segments) {
    for (const [pattern, label] of matches) if (pattern.test(segment)) return label;
  }
  return null;
}

export function workspaceGuide(workspace: string, project: string | null): string {
  const example = project ? path.basename(project).replace(/[^A-Za-z0-9_-]+/g, '-') : 'my-canvas';
  return '# Hadamard Canvas · CLI guide\n' +
    '\nWorkspace: ' + workspace + '\n' +
    (project ? 'Project: ' + project + '\n' : '') +
    '\nThis directory is the complete hcanvas workspace. Keep it with the project or back it up as-is.\n\n' +
    '## Layout\n\n' +
    '- docs/<docId>.json — documents (JSON schema hadamard-canvas/1)\n' +
    '- state.json — active document/page and agent sessions\n' +
    '- masters.json — reusable page masters\n' +
    '- daemon.json — local service URL + token (machine-local)\n' +
    '- exports/ — HTML/PDF/PNG/PPTX/DOCX outputs\n\n' +
    '## Start\n\n' +
    'hcanvas desktop --project ' + (project || workspace) + '\n\n' +
    '## Read\n\n' +
    'hcanvas context --json\n' +
    'hcanvas read ' + example + ' --format outline\n' +
    'hcanvas read ' + example + ' --format html --page <pageId>\n\n' +
    '## Write\n\n' +
    'hcanvas apply ' + example + ' --ops-file ops.json --base-revision <rev> --actor claude-code\n' +
    'hcanvas propose ' + example + ' --ops-file ops.json --base-revision <rev> --intent "Add a section"\n\n' +
    '## Multi-agent\n\n' +
    'hcanvas sessions create ' + example + ' --actor claude-code\n' +
    'export HCANVAS_SESSION=<sessionId>\n' +
    'hcanvas context --json\n\n' +
    '## Import / export\n\n' +
    'hcanvas export ' + example + ' --format pdf --out ./exports/deck.pdf\n' +
    'hcanvas import-scene ./board.excalidraw ' + example + '\n' +
    'hcanvas export-scene ' + example + ' --out ./exports/board.excalidraw\n' +
    'hcanvas export ' + example + ' --format pptx\n\n' +
    'Read before writing: always pass the latest revision returned by hcanvas context/read.\n';
}

export async function initWorkspace(root: string, project?: string | null): Promise<HcWorkspaceInfo> {
  const workspace = path.resolve(root);
  const projectPath = project ? path.resolve(project) : workspace.endsWith(path.sep + '.hcanvas') ? path.dirname(workspace) : null;
  await mkdir(workspace, { recursive: true });
  await mkdir(path.join(workspace, 'docs'), { recursive: true });
  await mkdir(path.join(workspace, 'exports'), { recursive: true });
  const infoPath = path.join(workspace, 'workspace.json');
  if (!existsSync(infoPath)) {
    await writeFile(infoPath, JSON.stringify({ schema: 'hadamard-canvas-workspace/1', project: projectPath, createdAt: new Date().toISOString() }, null, 2), 'utf8');
  }
  const guidePath = path.join(workspace, 'CLI.md');
  if (!existsSync(guidePath)) await writeFile(guidePath, workspaceGuide(workspace, projectPath), 'utf8');
  const ignorePath = path.join(workspace, '.gitignore');
  if (!existsSync(ignorePath)) await writeFile(ignorePath, 'daemon.json\nexports/\n', 'utf8');
  return { workspace, project: projectPath, guidePath, initialized: true };
}

export async function workspaceInfo(root: string): Promise<HcWorkspaceInfo & { guide: string }> {
  const workspace = path.resolve(root);
  const info = await initWorkspace(workspace);
  let guide = '';
  try { guide = await readFile(info.guidePath, 'utf8'); } catch { /* optional */ }
  let project = info.project;
  try {
    const saved = JSON.parse(await readFile(path.join(workspace, 'workspace.json'), 'utf8')) as { project?: string | null };
    if (saved.project) project = saved.project;
  } catch { /* optional */ }
  return { ...info, project, guide };
}