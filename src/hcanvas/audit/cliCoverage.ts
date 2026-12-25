export interface HcCliCommandCoverage {
  command: string;
  transport: 'service' | 'local';
  actions: readonly string[];
  mutates: boolean;
}

export const HCANVAS_CLI_COMMAND_COVERAGE: readonly HcCliCommandCoverage[] = [
  { command: 'status', transport: 'service', actions: ['state.read'], mutates: false },
  { command: 'context', transport: 'service', actions: ['context.read'], mutates: false },
  { command: 'agent', transport: 'service', actions: ['agent.windows', 'agent.tree', 'agent.run', 'agent.task.read', 'agent.task.cancel'], mutates: true },
  { command: 'open', transport: 'service', actions: ['agent.requests', 'desktop.start'], mutates: true },
  { command: 'settings', transport: 'service', actions: ['settings.read', 'settings.write'], mutates: true },
  { command: 'assets', transport: 'service', actions: ['asset.list', 'asset.upload', 'asset.delete'], mutates: true },
  { command: 'jobs', transport: 'service', actions: ['job.read', 'job.create', 'job.run', 'job.toggle', 'job.delete'], mutates: true },
  { command: 'resolve', transport: 'service', actions: ['document.resolve'], mutates: false },
  { command: 'docs', transport: 'service', actions: ['document.list', 'document.create', 'document.delete'], mutates: true },
  { command: 'read', transport: 'service', actions: ['document.read'], mutates: false },
  { command: 'lint', transport: 'service', actions: ['document.lint'], mutates: false },
  { command: 'compose', transport: 'service', actions: ['document.compose'], mutates: true },
  { command: 'apply', transport: 'service', actions: ['document.apply'], mutates: true },
  { command: 'propose', transport: 'service', actions: ['proposal.create'], mutates: true },
  { command: 'proposal', transport: 'service', actions: ['proposal.read', 'proposal.feedback', 'proposal.accept', 'proposal.reject'], mutates: true },
  { command: 'annotations', transport: 'service', actions: ['annotation.read', 'annotation.add', 'annotation.resolve', 'annotation.delete'], mutates: true },
  { command: 'import-scene', transport: 'service', actions: ['document.import'], mutates: true },
  { command: 'export-scene', transport: 'service', actions: ['document.export'], mutates: true },
  { command: 'export', transport: 'service', actions: ['document.export'], mutates: true },
  { command: 'masters', transport: 'service', actions: ['master.list', 'master.save', 'master.apply', 'master.delete'], mutates: true },
  { command: 'sessions', transport: 'service', actions: ['session.list', 'session.create', 'session.heartbeat', 'session.delete'], mutates: true },
  { command: 'audit', transport: 'service', actions: ['audit.list', 'audit.show', 'audit.export'], mutates: true },
  { command: 'git', transport: 'service', actions: ['git.read', 'git.log', 'git.compare', 'git.diff', 'git.init', 'git.identity', 'git.stage', 'git.unstage', 'git.discard', 'git.commit', 'git.branch.create', 'git.branch.switch', 'git.branch.rename', 'git.branch.delete', 'git.merge', 'git.revert', 'git.continue', 'git.abort', 'git.fetch', 'git.pull', 'git.push', 'git.ignore', 'git.restore'], mutates: true },
  { command: 'serve', transport: 'local', actions: ['service.start'], mutates: true },
  { command: 'desktop', transport: 'local', actions: ['desktop.start'], mutates: true },
  { command: 'extension', transport: 'local', actions: ['extension.manage'], mutates: true },
  { command: 'doctor', transport: 'local', actions: ['doctor.check'], mutates: false },
  { command: 'workspace', transport: 'local', actions: ['workspace.init', 'workspace.read'], mutates: true },
  { command: 'projects', transport: 'local', actions: ['project.list'], mutates: false },
  { command: 'guide', transport: 'local', actions: ['guide.read'], mutates: false },
  { command: 'schema', transport: 'local', actions: ['schema.read'], mutates: false },
  { command: 'template', transport: 'local', actions: ['template.list'], mutates: false },
] as const;

export const HCANVAS_CLI_COMMAND_ALIASES: Readonly<Record<string, string>> = {
  asset: 'assets',
  extensions: 'extension',
  plugin: 'extension',
  plugins: 'extension',
};

export function canonicalHcanvasCliCommand(command: string): string {
  return HCANVAS_CLI_COMMAND_ALIASES[command] || command;
}

export function hcanvasCliCoverage(command: string): HcCliCommandCoverage | undefined {
  const canonical = canonicalHcanvasCliCommand(command);
  return HCANVAS_CLI_COMMAND_COVERAGE.find(entry => entry.command === canonical);
}
