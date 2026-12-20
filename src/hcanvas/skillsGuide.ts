import { HCANVAS_SCHEMA, type HcDocument, type HcPage } from './types.js';
import { HCANVAS_SKILLS_DOC_ID, HCANVAS_SKILLS_GUIDE_PAGE_ID } from './skillsShared.js';
import type { HcanvasSkillInfo, HcanvasSkillsScan, HcanvasSkillSourceInfo } from './skillsCatalog.js';

export type SkillsGuideLanguage = 'en' | 'zh';

export interface SkillsGuideCoverage {
  total: number;
  documented: number;
  missing: string[];
}

export interface SkillsGuideSummary {
  id: string;
  title: string;
  revision: number;
  pageId: string;
  pageName: string;
  updatedAt: string;
  cellCount: number;
  headings: string[];
}

export interface SkillsGuidePayload {
  ok: true;
  kind: 'hcanvas-skills-guide';
  language: SkillsGuideLanguage;
  workspace: string | null;
  projectRoot: string;
  document: SkillsGuideSummary;
  documentKind: 'hadamard-notebook';
  counts: HcanvasSkillsScan['counts'];
  roots: HcanvasSkillsScan['roots'];
  duplicates: string[];
  coverage: SkillsGuideCoverage;
  skills: HcanvasSkillInfo[];
  instructions: string[];
  nextCommands: {
    scan: string;
    read: string;
    lint: string;
    schemaOps: string;
    dryRun: string;
    apply: string;
  };
}

function quoted(value: string): string {
  return '"' + value.replace(/\\/g, '\\\\').replace(/"/g, '\\"') + '"';
}

function dateOnly(value: string | undefined): string {
  if (!value) return '';
  return value.slice(0, 10);
}

export function skillsGuideTitle(language: SkillsGuideLanguage): string {
  return language === 'zh' ? 'Skills 说明文档' : 'Skills guide';
}

export function skillsGuidePageName(language: SkillsGuideLanguage): string {
  return language === 'zh' ? 'Skills 说明' : 'Skills guide';
}

function skillCells(scan: HcanvasSkillsScan, language: SkillsGuideLanguage): Array<{ id: string; kind: 'markdown'; source: string }> {
  const zh = language === 'zh';
  const cells: Array<{ id: string; kind: 'markdown'; source: string }> = [];
  let serial = 0;
  const add = (id: string, source: string): void => {
    serial += 1;
    cells.push({ id: 'nbcell_skills_' + id + '_' + serial, kind: 'markdown', source });
  };
  const global = scan.skills.filter(skill => skill.scope === 'global');
  const project = scan.skills.filter(skill => skill.scope === 'project');

  for (const group of [
    { scope: 'global' as const, label: zh ? '全局 Skills' : 'Global skills', root: scan.roots.global, skills: global },
    { scope: 'project' as const, label: zh ? '项目 Skills' : 'Project skills', root: scan.roots.project, skills: project },
  ]) {
    add(group.scope + '_heading', '## ' + group.label + ' · ' + group.skills.length + '\n\n' + (zh ? '扫描路径：' : 'Scanned path: ') + '`' + group.root.path + '`' + (group.root.exists ? '' : (zh ? '（目录不存在）' : ' (directory missing)')) + '\n');
    for (const [index, skill] of group.skills.entries()) {
      add(group.scope + '_' + index, skillMarkdown(skill, language));
    }
  }
  return cells;
}

function firstSentence(value: string, limit = 120): string {
  const normalized = value.replace(/\s+/gu, ' ').trim();
  const end = normalized.search(/[。.!?！？]\s/u);
  const sentence = end > 0 ? normalized.slice(0, end + 1) : normalized;
  return sentence.length > limit ? sentence.slice(0, limit - 1).trimEnd() + '…' : sentence;
}

function codeList(values: readonly string[]): string {
  return values.map(value => '`' + value + '`').join('、');
}

function invocationCopy(skill: HcanvasSkillInfo, language: SkillsGuideLanguage): string {
  const zh = language === 'zh';
  if (skill.invocation === 'manual') {
    return zh
      ? '仅手动触发（`disable-model-invocation: true`）：description 不进入模型技能目录，不会自动加载；需要用户手动调用。'
      : 'Manual only (`disable-model-invocation: true`): hidden from the model skill catalog and never auto-loaded; the user must invoke it explicitly.';
  }
  if (skill.invocation === 'model-only') {
    return zh
      ? '仅模型自动调用（`user-invocable: false`）：用户不能手动调用，模型会按 description 按需加载。'
      : 'Model-only (`user-invocable: false`): the user cannot invoke it directly; the model can load it on demand from its description.';
  }
  return zh
    ? '自动加载（model-invoked）：description 会进入技能目录，模型可按任务按需加载完整 SKILL.md，也可以手动点名调用。'
    : 'Automatically available (model-invoked): the description stays in the skill catalog and the model can load the full SKILL.md on demand; the user can also invoke it by name.';
}

function usageExample(skill: HcanvasSkillInfo, language: SkillsGuideLanguage): string {
  const zh = language === 'zh';
  const purpose = firstSentence(skill.description, 96);
  if (skill.invocation === 'manual') {
    const hint = skill.argumentHint ? (zh ? '，按提示补充：' + skill.argumentHint : ', with the prompt hint: ' + skill.argumentHint) : '';
    return zh
      ? '在对话中手动点名 `' + skill.name + '` 技能' + hint + '。例：`' + skill.name + ' ' + (skill.argumentHint || purpose) + '`'
      : 'Call the `' + skill.name + '` skill explicitly' + hint + '. Example: `' + skill.name + ' ' + (skill.argumentHint || purpose) + '`';
  }
  if (skill.invocation === 'model-only') {
    return zh
      ? '由模型按需调用；例：描述任务“' + purpose + '”。'
      : 'The model can invoke it when relevant; example task: “' + purpose + '”.';
  }
  return zh
    ? '对 Agent 说：“用 ' + skill.name + ' 技能：' + purpose + '”。'
    : 'Ask the agent: “Use the ' + skill.name + ' skill: ' + purpose + '”.';
}

function sourceCopy(source: HcanvasSkillSourceInfo, language: SkillsGuideLanguage): string {
  const zh = language === 'zh';
  const parts: string[] = [source.label];
  if (source.commit) parts.push('@ ' + source.commit.slice(0, 7));
  if (source.version) parts.push('v' + source.version);
  if (source.installedAt) parts.push((zh ? '安装于 ' : 'installed ') + dateOnly(source.installedAt));
  if (source.relationship === 'dependency') parts.push(zh ? '依赖安装' : 'dependency install');
  if (source.relationship === 'requested') parts.push(zh ? '指定安装' : 'requested install');
  if (source.license) parts.push(source.license);
  return parts.join(' · ');
}

function dependenciesCopy(skill: HcanvasSkillInfo, language: SkillsGuideLanguage): string {
  const zh = language === 'zh';
  const parts: string[] = [];
  const deps = skill.dependencies;
  if (deps.bins.length) parts.push('CLI ' + codeList(deps.bins));
  if (deps.env.length) parts.push((zh ? '环境变量 ' : 'environment ') + codeList(deps.env));
  const related = [...new Set([...deps.siblingSkills, ...deps.relatedSkills])];
  if (related.length) parts.push((zh ? '相关 skills：' : 'related skills: ') + codeList(related));
  if (deps.allowedTools.length) parts.push((zh ? '声明工具：' : 'declared tools: ') + codeList(deps.allowedTools));
  if (deps.compatibility) parts.push((zh ? '兼容性：' : 'compatibility: ') + deps.compatibility.replace(/\s+/gu, ' ').trim());
  if (!parts.length) return zh ? '未声明额外依赖。' : 'No additional dependencies declared.';
  return parts.join(zh ? '；' : '; ');
}

function skillMarkdown(skill: HcanvasSkillInfo, language: SkillsGuideLanguage): string {
  const zh = language === 'zh';
  const scope = skill.scope === 'global' ? (zh ? '全局' : 'global') : (zh ? '项目' : 'project');
  const lines: string[] = [];
  lines.push('### ' + skill.name + ' · ' + scope);
  lines.push('');
  lines.push('- **' + (zh ? '用途' : 'Purpose') + '**：' + skill.description.replace(/\s+/gu, ' ').trim());
  lines.push('- **' + (zh ? '使用说明' : 'Usage') + '**：' + invocationCopy(skill, language));
  lines.push('- **' + (zh ? '使用方法示例' : 'Usage example') + '**：' + usageExample(skill, language));
  lines.push('- **' + (zh ? '依赖' : 'Dependencies') + '**：' + dependenciesCopy(skill, language));
  if (skill.source) lines.push('- **' + (zh ? '来源' : 'Source') + '**：' + sourceCopy(skill.source, language));
  if (skill.version) lines.push('- **' + (zh ? '版本' : 'Version') + '**：' + skill.version);
  lines.push('- **' + (zh ? '路径' : 'Path') + '**：`' + skill.skillFile + '`');
  if (skill.warnings.length) lines.push('- **' + (zh ? '提示' : 'Warnings') + '**：' + skill.warnings.join('；'));
  return lines.join('\n') + '\n';
}

export function skillsGuideInstructions(language: SkillsGuideLanguage): string[] {
  if (language === 'zh') return [
    '这份文档是 Hcanvas 专属的 Skills 说明文档：它不属于普通文档列表，底层是一个 hadamard-notebook 页面。请勿把它当作普通文档复制或删除。',
    '只维护这份说明文档，不要为了更新说明去改 .agents/skills 下的 SKILL.md；安装、删除或修改 skill 之前先征求用户同意。',
    'Hcanvas 目前只扫描两个根目录：全局 ~/.agents/skills，以及当前项目根的 .agents/skills。其他目录暂不纳入。',
    '文档应覆盖每个已安装 skill：用途、使用说明（自动加载还是仅手动触发）、使用方法示例、依赖，以及已知来源。来源或依赖未知时不要编造，直接不写来源。',
    '先运行 hcanvas skills list 获取最新扫描，对照 coverage.missing 与文档正文。skill 安装、更新或删除后，更新概览计数和对应章节；同名 skill 同时存在于全局和项目时，分别保留条目并注明作用域。',
    '通过文档 CLI 修改：先用 hcanvas read "doc_skillsguide" --format json 获取最新 revision 和 notebook cells；准备 ops 文件，再运行 hcanvas apply "doc_skillsguide" --ops-file <ops.json> --base-revision <rev> --dry-run；确认后再去掉 --dry-run。不要直接编辑 .hcanvas/docs/*.json。',
    '改完后重新读取或运行 hcanvas lint，确认内容完整，并报告新的 revision。',
  ];
  return [
    'This is Hcanvas\'s dedicated Skills guide: it is not in the ordinary documents list and is stored as a hadamard-notebook page. Do not copy or delete it as an ordinary document.',
    'Maintain only this guide document. Do not edit SKILL.md files under .agents/skills just to update the guide; ask the user before installing, removing or changing a skill.',
    'Hcanvas scans exactly two roots for now: global ~/.agents/skills and the current project root .agents/skills. Other roots are not included.',
    'The guide should cover every installed skill: purpose, usage (automatic model-invoked loading or manual-only), a usage example, dependencies, and a source only when known. Never invent a source or dependency; omit unknown sources.',
    'Run hcanvas skills list first for a fresh scan and compare coverage.missing with the guide. After skills are installed, updated or removed, update overview counts and sections. Keep separate entries with their scope when a name exists in both global and project scopes.',
    'Edit through the document CLI: run hcanvas read "doc_skillsguide" --format json to get the latest revision and notebook cells; write an ops file, then hcanvas apply "doc_skillsguide" --ops-file <ops.json> --base-revision <rev> --dry-run; remove --dry-run after confirming. Never edit .hcanvas/docs/*.json directly.',
    'After editing, read again or run hcanvas lint, confirm the content, and report the new revision.',
  ];
}

export function skillsGuideNextCommands(workspace: string | null): SkillsGuidePayload['nextCommands'] {
  const route = workspace ? ' --workspace ' + quoted(workspace) : '';
  return {
    scan: 'hcanvas skills list' + route + ' --pretty',
    read: 'hcanvas read ' + quoted(HCANVAS_SKILLS_DOC_ID) + route + ' --format json --pretty',
    lint: 'hcanvas lint ' + quoted(HCANVAS_SKILLS_DOC_ID) + route + ' --pretty',
    schemaOps: 'hcanvas schema ops --pretty',
    dryRun: 'hcanvas apply ' + quoted(HCANVAS_SKILLS_DOC_ID) + route + ' --ops-file ops.json --base-revision <rev> --dry-run --pretty',
    apply: 'hcanvas apply ' + quoted(HCANVAS_SKILLS_DOC_ID) + route + ' --ops-file ops.json --base-revision <rev> --pretty',
  };
}

export function buildSkillsGuideDocument(scan: HcanvasSkillsScan, options: { language?: SkillsGuideLanguage; now?: Date } = {}): HcDocument {
  const language = options.language || 'en';
  const now = (options.now || new Date()).toISOString();
  const zh = language === 'zh';
  const scannedAt = dateOnly(scan.scannedAt);
  const overview = [
    '# ' + skillsGuideTitle(language),
    '',
    zh
      ? '> 本文件是 Hcanvas 专属的 Skills 说明文档，不属于普通文档列表；底层沿用 Notebook 格式，可以直接在 Notebook 编辑器里维护。'
      : '> This is Hcanvas\'s dedicated Skills guide. It is not part of the ordinary documents list and uses the Notebook format; edit it in the Notebook editor.',
    '',
    (zh ? '- 扫描范围：仅全局 ' : '- Scan scope: global ') + '`~/.agents/skills`' + (zh ? ' 与当前项目 ' : ' and the current project ') + '`.agents/skills`',
    (zh ? '- 最近扫描：' : '- Last scan: ') + scannedAt,
    (zh ? '- 技能总数：' : '- Total skills: ') + scan.counts.total + '（' + (zh ? '全局 ' : 'global ') + scan.counts.global + ' · ' + (zh ? '项目 ' : 'project ') + scan.counts.project + '）',
    (zh ? '- 自动加载（模型可调用）：' : '- Automatic (model-invoked): ') + scan.counts.auto + (zh ? ' 个 · 仅手动触发：' : ' · manual only: ') + scan.counts.manual + (zh ? ' 个' : ''),
    ...(scan.duplicates.length ? [(zh ? '- 同名（全局与项目各有一份）：' : '- Duplicate names (global and project): ') + scan.duplicates.join('、')] : []),
    ...(scan.diagnostics.length ? [(zh ? '- 扫描诊断：' : '- Scan diagnostics: ') + scan.diagnostics.length] : []),
    '',
    zh ? '## 维护说明' : '## How to maintain this guide',
    '',
    ...skillsGuideInstructions(language).map((line, index) => (index + 1) + '. ' + line),
    '',
    zh ? '本文件初稿由 Hcanvas 根据当前扫描生成；Hcanvas 不会在每次启动时覆盖你的正文，请通过 Agent 或编辑器维护它。' : 'This initial draft was generated by Hcanvas from the current scan. Hcanvas does not overwrite your edits at startup; maintain it through the Notebook editor or an agent.',
    '',
  ].join('\n');
  const allCells = skillCells(scan, language);
  const cells = [
    { id: 'nbcell_skills_overview', kind: 'markdown' as const, source: overview },
    ...allCells,
  ];
  const page: HcPage = {
    id: HCANVAS_SKILLS_GUIDE_PAGE_ID,
    name: skillsGuidePageName(language),
    mode: 'extension',
    width: 1280,
    height: 820,
    background: '#ffffff',
    extension: {
      format: 'hadamard-notebook',
      data: {
        version: 1,
        cells,
        metadata: { hcanvasSkillsGuide: { version: 1, generatedAt: now, language } },
      },
    },
  };
  return {
    schema: HCANVAS_SCHEMA,
    id: HCANVAS_SKILLS_DOC_ID,
    title: skillsGuideTitle(language),
    revision: 0,
    createdAt: now,
    updatedAt: now,
    pages: [page],
    proposals: [],
    history: [],
    notes: zh
      ? 'Hcanvas 专属 Skills 说明文档。通过 hcanvas skills guide 获取维护说明；该文档不出现在普通文档列表中。'
      : 'Dedicated Hcanvas Skills guide. Run hcanvas skills guide for maintenance instructions; it is excluded from the ordinary documents list.',
  };
}

export function skillsGuideDocumentText(doc: HcDocument): string {
  const parts: string[] = [];
  for (const page of doc.pages) {
    const data = page.extension?.data as { cells?: Array<{ source?: unknown }> } | undefined;
    if (Array.isArray(data?.cells)) for (const cell of data.cells) if (typeof cell.source === 'string') parts.push(cell.source);
  }
  return parts.join('\n\n');
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export function skillsGuideCoverage(scan: HcanvasSkillsScan, doc: HcDocument): SkillsGuideCoverage {
  const text = skillsGuideDocumentText(doc);
  const missing = scan.skills.filter(skill => {
    const scopeWord = skill.scope === 'global' ? '(?:全局|global)' : '(?:项目|project)';
    const heading = new RegExp('^#{1,6}\\s+' + escapeRegExp(skill.name) + '\\s*·\\s*' + scopeWord + '\\s*$', 'mu');
    return !heading.test(text);
  }).map(skill => skill.scope + ':' + skill.name);
  return { total: scan.skills.length, documented: scan.skills.length - missing.length, missing };
}

export function skillsGuideSummary(doc: HcDocument): SkillsGuideSummary {
  const page = doc.pages[0];
  const data = page?.extension?.data as { cells?: Array<{ source?: unknown }> } | undefined;
  const cells = Array.isArray(data?.cells) ? data.cells : [];
  const headings: string[] = [];
  for (const cell of cells) {
    if (typeof cell.source !== 'string') continue;
    for (const line of cell.source.split(/\r?\n/u)) {
      if (/^#{1,6}\s+/u.test(line)) headings.push(line.replace(/^#{1,6}\s+/u, '').trim());
    }
  }
  return {
    id: doc.id,
    title: doc.title,
    revision: doc.revision,
    pageId: page?.id || '',
    pageName: page?.name || '',
    updatedAt: doc.updatedAt,
    cellCount: cells.length,
    headings: headings.slice(0, 200),
  };
}

export function buildSkillsGuidePayload(scan: HcanvasSkillsScan, doc: HcDocument, language: SkillsGuideLanguage): SkillsGuidePayload {
  return {
    ok: true,
    kind: 'hcanvas-skills-guide',
    language,
    workspace: scan.workspace || null,
    projectRoot: scan.projectRoot,
    document: skillsGuideSummary(doc),
    documentKind: 'hadamard-notebook',
    counts: scan.counts,
    roots: scan.roots,
    duplicates: scan.duplicates,
    coverage: skillsGuideCoverage(scan, doc),
    skills: scan.skills,
    instructions: skillsGuideInstructions(language),
    nextCommands: skillsGuideNextCommands(scan.workspace || null),
  };
}
