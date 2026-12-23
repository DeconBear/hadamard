import { autocompletion, type CompletionContext } from '@codemirror/autocomplete';
import { StreamLanguage } from '@codemirror/language';
import { EditorState } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import { basicSetup } from 'codemirror';

import {
  applyOrchadamaCanvasOps,
  createOrchadamaNode,
  emptyOrchadamaLayout,
  OrchadamaParseError,
  OrchadamaValidationError,
  parseOrchadama,
  projectOrchadamaCanvas,
  serializeOrchadama,
  simulateOrchadama,
  type JsonObject,
  type OrchadamaCanvasOp,
  type OrchadamaDocument,
  type OrchadamaLayoutMetadata,
  type SimulationOptions,
} from '../core/index.js';

interface BootConfig { token: string; apiBase: string }
interface StoredDocument { revision: number; source: string; layout: Record<string, unknown> }
declare global { interface Window { __ORCHADAMA_CONFIG__: BootConfig } }

const config = window.__ORCHADAMA_CONFIG__;
const $ = <T extends HTMLElement = HTMLElement>(selector: string) => document.querySelector<T>(selector)!;
const revision = $('#revision');
const dirty = $('#dirty');
const status = $('#status');
const save = $<HTMLButtonElement>('#save');
const reload = $<HTMLButtonElement>('#reload');
const canvasState = $('#canvasState');
const selectedNode = $('#selectedNode');
const nodeLabel = $<HTMLInputElement>('#nodeLabel');
const addAgent = $<HTMLButtonElement>('#addAgent');
const connectNode = $<HTMLButtonElement>('#connectNode');
const deleteNode = $<HTMLButtonElement>('#deleteNode');
const openRun = $<HTMLButtonElement>('#openRun');
const runDrawer = $('#runDrawer');
let documentState: StoredDocument = { revision: 0, source: '', layout: {} };
let ast: OrchadamaDocument | undefined;
let layout = emptyOrchadamaLayout();
let selectedId: string | undefined;
let connectFrom: string | undefined;
let applying = false;
let isDirty = false;
let draftValid = false;
let nodeSequence = 1;
let edgeSequence = 1;

async function api<T>(pathname: string, init: RequestInit = {}): Promise<T> {
  const response = await fetch(config.apiBase + pathname, {
    ...init,
    headers: { 'x-orchadama-token': config.token, ...(init.body ? { 'content-type': 'application/json' } : {}), ...(init.headers ?? {}) },
  });
  const payload = await response.json() as { error?: string; diagnostics?: { message: string }[] };
  if (!response.ok) throw new Error(payload.diagnostics?.[0]?.message || payload.error || `Request failed (${response.status}).`);
  return payload as T;
}

const dslLanguage = StreamLanguage.define({
  token(stream) {
    if (stream.eatSpace()) return null;
    if (stream.match(/^#.*/u)) return 'comment';
    if (stream.match(/^"(?:\\.|[^"\\])*"/u)) return 'string';
    if (stream.match(/^(?:0|[1-9][0-9]*)(?:\.[0-9]+)?/u)) return 'number';
    if (stream.match(/^(?:orchadama|entry|node|edge|when)\b/u)) return 'keyword';
    if (stream.match(/^(?:input|agent|tool|decision|parallel|loop|output|true|false|null)\b/u)) return 'atom';
    if (stream.match(/^(?:->|===|!==|==|!=|<=|>=|&&|\|\||[=<>+\-*/%!])/u)) return 'operator';
    if (stream.match(/^[A-Za-z_][A-Za-z0-9_-]*/u)) return 'variableName';
    stream.next();
    return null;
  },
});
function completions(context: CompletionContext) {
  const word = context.matchBefore(/[A-Za-z0-9_-]*/u);
  if (!word || (word.from === word.to && !context.explicit)) return null;
  return {
    from: word.from,
    options: [
      ...['orchadama 1', 'entry ', 'node ', 'edge ', ' when '].map(label => ({ label, type: 'keyword' })),
      ...['input', 'agent', 'tool', 'decision', 'parallel', 'loop', 'output'].map(label => ({ label, type: 'type' })),
      ...['label=""', 'prompt=""', 'maxIterations=3', 'input.', 'nodes.'].map(label => ({ label, type: 'property' })),
    ],
  };
}
const view = new EditorView({
  parent: $('#editor'),
  state: EditorState.create({
    doc: '',
    extensions: [
      basicSetup,
      dslLanguage,
      autocompletion({ override: [completions] }),
      EditorView.theme({ '&': { height: '100%' }, '.cm-scroller': { fontFamily: 'Consolas, SFMono-Regular, monospace' } }),
      EditorView.updateListener.of(update => { if (update.docChanged && !applying) onDraft(update.state.doc.toString()); }),
    ],
  }),
});
function setEditorSource(source: string): void {
  applying = true;
  view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: source } });
  applying = false;
}
function diagnosticsMessage(error: unknown): string {
  if (error instanceof OrchadamaParseError || error instanceof OrchadamaValidationError) {
    const first = error.diagnostics[0];
    return first ? `${first.message}${first.line ? ` (line ${first.line}, column ${first.column ?? 1})` : ''}` : error.message;
  }
  return error instanceof Error ? error.message : String(error);
}
function updateControls(): void {
  dirty.textContent = !draftValid ? 'invalid draft' : isDirty ? 'unsaved' : 'saved';
  dirty.classList.toggle('error', !draftValid);
  save.disabled = !draftValid || !isDirty;
  canvasState.textContent = !draftValid ? 'showing last valid AST' : isDirty ? 'AST synchronized · unsaved' : 'AST synchronized';
  addAgent.disabled = !ast;
  openRun.disabled = !ast || !draftValid;
  const node = ast?.nodes.find(candidate => candidate.id === selectedId);
  selectedNode.textContent = node ? `${node.id} · ${node.kind}` : 'None';
  nodeLabel.disabled = !node;
  nodeLabel.value = node && typeof node.properties.label === 'string' ? node.properties.label : '';
  deleteNode.disabled = !node || node.id === ast?.entry;
  connectNode.disabled = !node || node.kind === 'output';
}
function onDraft(source: string): void {
  isDirty = true;
  try {
    const next = parseOrchadama(source);
    ast = next;
    draftValid = true;
    status.textContent = 'Valid DSL · canvas updated from code.';
    renderCanvas();
  } catch (error) {
    draftValid = false;
    status.textContent = diagnosticsMessage(error) + ' · last valid canvas preserved.';
  }
  updateControls();
}
function normalizeLayout(value: Record<string, unknown>): OrchadamaLayoutMetadata {
  if (value.version === 1 && value.nodes && typeof value.nodes === 'object' && !Array.isArray(value.nodes)) return value as unknown as OrchadamaLayoutMetadata;
  return emptyOrchadamaLayout();
}
async function load(): Promise<void> {
  reload.disabled = true;
  status.textContent = 'Loading document…';
  try {
    const result = await api<{ document: StoredDocument }>('/document');
    documentState = result.document;
    layout = normalizeLayout(documentState.layout);
    ast = parseOrchadama(documentState.source);
    draftValid = true;
    isDirty = false;
    selectedId = undefined;
    connectFrom = undefined;
    setEditorSource(documentState.source);
    revision.textContent = `revision ${documentState.revision}`;
    status.textContent = 'Document loaded · AST and layout restored.';
    renderCanvas();
  } catch (error) {
    draftValid = false;
    status.textContent = diagnosticsMessage(error);
  } finally {
    reload.disabled = false;
    updateControls();
  }
}
function uniqueNodeId(): string {
  while (ast?.nodes.some(node => node.id === `agent_${nodeSequence}`)) nodeSequence += 1;
  return `agent_${nodeSequence++}`;
}
function uniqueEdgeId(): string {
  while (ast?.edges.some(edge => edge.id === `edge_${edgeSequence}`)) edgeSequence += 1;
  return `edge_${edgeSequence++}`;
}
function commitOps(ops: OrchadamaCanvasOp[]): boolean {
  if (!ast) return false;
  try {
    const next = applyOrchadamaCanvasOps({ document: ast, layout }, ops);
    ast = next.document;
    layout = next.layout;
    setEditorSource(serializeOrchadama(ast));
    draftValid = true;
    isDirty = true;
    status.textContent = 'Canvas transaction applied · code regenerated from the shared AST.';
    renderCanvas();
    updateControls();
    return true;
  } catch (error) {
    status.textContent = diagnosticsMessage(error);
    return false;
  }
}
function nodePosition(nodeId: string): { x: number; y: number } {
  const projected = projectOrchadamaCanvas(ast as OrchadamaDocument, layout);
  return projected.nodes.find(node => node.id === nodeId)?.position ?? { x: 0, y: 0 };
}
function renderEdges(override?: { id: string; x: number; y: number }): void {
  if (!ast) return;
  const svg = $<SVGSVGElement>('#canvasEdges');
  svg.replaceChildren();
  const defs = document.createElementNS('http://www.w3.org/2000/svg', 'defs');
  defs.innerHTML = '<marker id="arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse"><path d="M 0 0 L 10 5 L 0 10 z" fill="#94a3b8"/></marker>';
  svg.appendChild(defs);
  for (const edge of ast.edges) {
    const from = override?.id === edge.from ? override : nodePosition(edge.from);
    const to = override?.id === edge.to ? override : nodePosition(edge.to);
    const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    path.setAttribute('d', `M ${from.x + 180} ${from.y + 34} C ${from.x + 230} ${from.y + 34}, ${to.x - 50} ${to.y + 34}, ${to.x} ${to.y + 34}`);
    path.setAttribute('class', 'edge-path');
    path.setAttribute('marker-end', 'url(#arrow)');
    svg.appendChild(path);
    const text = document.createElementNS('http://www.w3.org/2000/svg', 'text');
    text.setAttribute('x', String((from.x + 180 + to.x) / 2));
    text.setAttribute('y', String((from.y + to.y) / 2 + 24));
    text.setAttribute('class', 'edge-label');
    text.textContent = edge.condition ? `${edge.id} · ${edge.condition}` : edge.id;
    svg.appendChild(text);
  }
}
function renderCanvas(): void {
  const container = $('#canvasNodes');
  container.replaceChildren();
  $('#canvasEmpty').classList.toggle('hidden', Boolean(ast?.nodes.length));
  if (!ast) { $('#canvasEdges').replaceChildren(); return; }
  const projected = projectOrchadamaCanvas(ast, layout);
  for (const node of projected.nodes) {
    const card = document.createElement('div');
    card.className = 'node-card' + (node.id === selectedId ? ' selected' : '') + (node.id === connectFrom ? ' connecting' : '');
    card.dataset.nodeId = node.id;
    card.style.left = `${node.position.x}px`;
    card.style.top = `${node.position.y}px`;
    card.tabIndex = 0;
    card.setAttribute('role', 'button');
    const kind = document.createElement('span');
    kind.className = 'node-kind';
    kind.textContent = node.kind;
    const title = document.createElement('strong');
    title.textContent = typeof node.properties.label === 'string' ? node.properties.label : node.id;
    const id = document.createElement('small');
    id.textContent = node.id;
    card.append(kind, title, id);
    card.addEventListener('click', () => {
      if (connectFrom && connectFrom !== node.id) {
        if (commitOps([{ type: 'connect', edge: { id: uniqueEdgeId(), from: connectFrom, to: node.id } }])) connectFrom = undefined;
      }
      selectedId = node.id;
      renderCanvas();
      updateControls();
    });
    card.addEventListener('keydown', event => { if (event.key === 'Enter' || event.key === ' ') card.click(); });
    card.addEventListener('pointerdown', event => {
      if (connectFrom) return;
      event.preventDefault();
      selectedId = node.id;
      const start = { x: event.clientX, y: event.clientY };
      const initial = { ...node.position };
      let latest = initial;
      const move = (pointer: PointerEvent) => {
        latest = { x: Math.max(0, initial.x + pointer.clientX - start.x), y: Math.max(0, initial.y + pointer.clientY - start.y) };
        card.style.left = `${latest.x}px`;
        card.style.top = `${latest.y}px`;
        renderEdges({ id: node.id, ...latest });
      };
      const up = () => {
        window.removeEventListener('pointermove', move);
        window.removeEventListener('pointerup', up);
        commitOps([{ type: 'move-node', nodeId: node.id, x: latest.x, y: latest.y }]);
      };
      window.addEventListener('pointermove', move);
      window.addEventListener('pointerup', up, { once: true });
    });
    container.appendChild(card);
  }
  renderEdges();
}
addAgent.addEventListener('click', () => {
  if (!ast) return;
  const from = selectedId ?? ast.entry;
  const source = ast.nodes.find(node => node.id === from);
  const outgoing = ast.edges.filter(edge => edge.from === from);
  if (!source || source.kind === 'output' || (!['parallel', 'decision', 'loop'].includes(source.kind) && outgoing.length)) {
    status.textContent = 'Select a node with an available outgoing connection.';
    return;
  }
  const id = uniqueNodeId();
  if (commitOps([
    { type: 'add-node', node: createOrchadamaNode(id, 'agent', { label: 'New Agent' }) },
    { type: 'connect', edge: { id: uniqueEdgeId(), from, to: id } },
  ])) selectedId = id;
  renderCanvas();
  updateControls();
});
connectNode.addEventListener('click', () => {
  if (!selectedId) return;
  connectFrom = selectedId;
  status.textContent = `Select a target for ${connectFrom}.`;
  renderCanvas();
});
deleteNode.addEventListener('click', () => {
  if (!selectedId) return;
  if (commitOps([{ type: 'remove-node', nodeId: selectedId }])) selectedId = undefined;
  renderCanvas();
  updateControls();
});
nodeLabel.addEventListener('change', () => { if (selectedId) commitOps([{ type: 'set-label', nodeId: selectedId, label: nodeLabel.value }]); });
save.addEventListener('click', async () => {
  const source = view.state.doc.toString();
  try { ast = parseOrchadama(source); draftValid = true; }
  catch (error) { draftValid = false; status.textContent = diagnosticsMessage(error); updateControls(); return; }
  save.disabled = true;
  status.textContent = 'Validating and saving…';
  try {
    const result = await api<{ document: StoredDocument }>('/document', {
      method: 'PUT',
      body: JSON.stringify({ baseRevision: documentState.revision, source, layout }),
    });
    documentState = result.document;
    revision.textContent = `revision ${documentState.revision}`;
    isDirty = false;
    status.textContent = 'Saved · semantic AST and independent layout committed with CAS.';
  } catch (error) { status.textContent = diagnosticsMessage(error); }
  updateControls();
});
reload.addEventListener('click', () => { void load(); });
const importFile = $<HTMLInputElement>('#importFile');
$('#importButton').addEventListener('click', () => {
  if (isDirty) { status.textContent = 'Save or reload the current draft before importing.'; return; }
  importFile.click();
});
importFile.addEventListener('change', async () => {
  const file = importFile.files?.[0];
  if (!file) return;
  status.textContent = `Importing ${file.name} without executing source content…`;
  try {
    const result = await api<{ document: StoredDocument; report: { warnings: string[] } }>('/import', {
      method: 'POST',
      body: JSON.stringify({ baseRevision: documentState.revision, fileName: file.name, content: await file.text() }),
    });
    documentState = result.document;
    layout = normalizeLayout(documentState.layout);
    ast = parseOrchadama(documentState.source);
    setEditorSource(documentState.source);
    revision.textContent = `revision ${documentState.revision}`;
    draftValid = true;
    isDirty = false;
    selectedId = undefined;
    status.textContent = `Imported ${file.name}. ${result.report.warnings.length} review warning(s).${result.report.warnings[0] ? ' ' + result.report.warnings[0] : ''}`;
    status.title = result.report.warnings.join('\n');
    renderCanvas();
  } catch (error) { status.textContent = diagnosticsMessage(error); }
  finally { importFile.value = ''; updateControls(); }
});
openRun.addEventListener('click', () => { runDrawer.classList.remove('hidden'); $('#runInput').focus(); });
$('#closeRun').addEventListener('click', () => runDrawer.classList.add('hidden'));
$('#executeRun').addEventListener('click', () => {
  if (!ast) return;
  try {
    const input = JSON.parse($<HTMLTextAreaElement>('#runInput').value) as JsonObject;
    const mocks = JSON.parse($<HTMLTextAreaElement>('#runMocks').value) as NonNullable<SimulationOptions['mocks']>;
    if (!input || typeof input !== 'object' || Array.isArray(input) || !mocks || typeof mocks !== 'object' || Array.isArray(mocks)) throw new Error('Input and mocks must be JSON objects.');
    const result = simulateOrchadama(ast, { input, mocks, maxSteps: 200, maxLoopIterations: 50 });
    $('#runSummary').textContent = `${result.status} · ${result.steps} steps · ${result.trace.length} events`;
    $('#runTrace').textContent = JSON.stringify(result, null, 2);
  } catch (error) {
    $('#runSummary').textContent = 'invalid input';
    $('#runTrace').textContent = diagnosticsMessage(error);
  }
});
void load();
