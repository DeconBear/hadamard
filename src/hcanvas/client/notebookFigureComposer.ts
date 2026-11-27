import { HC_NOTEBOOK_FIGURE_CREATE_EVENT, type HcFigureInsertRequest, type HcFigureSource, type HcNotebookFigure } from '../notebook/figures.js';
import type { NotebookSource } from '../notebook/references.js';

interface NotebookFigureRequest {
  <T = Record<string, unknown>>(pathname: string, init?: RequestInit): Promise<T>;
}

interface CreateNotebookFigureInput {
  id?: string;
  kind?: 'svg' | 'canvas';
  caption?: string;
  alt?: string;
  width?: number;
  source: HcFigureSource;
}

export const NOTEBOOK_INTERACTIVE_FIGURE_HTML = `<style>body{font-family:Inter,system-ui,sans-serif;padding:24px;color:#252b36}label{display:block;margin-bottom:14px;font-weight:600}input{width:100%;accent-color:#6651b8}output{display:block;margin-top:18px;font:600 30px/1.4 Georgia,serif;color:#6651b8}small{display:block;margin-top:8px;color:#857d90}</style><label for="x">Input x · drag the slider</label><input id="x" type="range" min="0" max="10" step="1" value="3"><output id="y">9</output><small>f(x) = x² · self-contained and offline</small><script>const x=document.querySelector('#x');const y=document.querySelector('#y');const update=()=>{y.textContent=String(Number(x.value)*Number(x.value));};x.addEventListener('input',update);update();</script>`;

interface ComposerDeps {
  source?: NotebookSource;
  targetCellId?: string;
  request: NotebookFigureRequest;
  onInsert(detail: HcFigureInsertRequest): { targetCellId: string } | null;
  createHtml(input: CreateNotebookFigureInput & { html: string }, request: NotebookFigureRequest): Promise<HcNotebookFigure>;
  createSvg(input: CreateNotebookFigureInput & { svg: string }, request: NotebookFigureRequest): Promise<HcNotebookFigure>;
  toast(message: string, kind?: 'info' | 'success' | 'error'): void;
}

export function openNotebookFigureComposer(deps: ComposerDeps): void {
  const backdrop = document.createElement('div');
  backdrop.className = 'modal-backdrop nb-figure-composer-backdrop';
  backdrop.innerHTML = '<section class="modal small nb-figure-composer" role="dialog" aria-modal="true" aria-labelledby="figureComposerTitle">' +
    '<header class="modal-head"><div><strong id="figureComposerTitle">Insert figure</strong><small>Choose a drawing tool or add source directly</small></div><button type="button" class="icon-btn" data-figure-close aria-label="Close figure composer">×</button></header>' +
    '<div class="modal-body"><div class="nb-figure-create-options"><button type="button" data-figure-choice="canvas"><strong>Draw on Hcanvas</strong><small>Shapes, arrows, text and freehand drawing</small></button><button type="button" data-figure-choice="interactive"><strong>Interactive example</strong><small>Offline slider · f(x) = x²</small></button></div>' +
    '<div class="nb-figure-source-input"><label for="figureSourceKind">Source</label><div class="nb-figure-source-kind"><select id="figureSourceKind"><option value="svg">SVG diagram</option><option value="html">Interactive HTML</option></select><input id="figureCaption" type="text" maxlength="160" placeholder="Caption (optional)"></div><textarea id="figureSource" rows="8" spellcheck="false" placeholder="Paste SVG or HTML here"></textarea><p>SVG is static and sanitized. HTML runs in an offline sandbox without parent DOM access.</p><div class="nb-figure-composer-actions"><span data-figure-message role="status"></span><button type="button" class="btn primary" data-figure-insert>Insert source</button></div></div></div></section>';
  document.body.appendChild(backdrop);
  const close = (): void => { document.removeEventListener('keydown', keydown, true); backdrop.remove(); };
  const keydown = (event: KeyboardEvent): void => { if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); close(); } };
  document.addEventListener('keydown', keydown, true);
  backdrop.querySelector('[data-figure-close]')?.addEventListener('click', close);
  backdrop.addEventListener('click', event => { if (event.target === backdrop) close(); });
  const message = backdrop.querySelector<HTMLElement>('[data-figure-message]')!;
  const insert = async (kind: 'svg' | 'html', content: string, caption: string): Promise<void> => {
    if (!content.trim()) { message.textContent = 'Paste ' + (kind === 'svg' ? 'SVG' : 'HTML') + ' source first.'; return; }
    const source: HcFigureSource = { kind: 'agent', revision: 0 };
    const figure = kind === 'svg' ? await deps.createSvg({ svg: content, caption: caption || 'SVG diagram', source }, deps.request) : await deps.createHtml({ html: content, caption: caption || 'Interactive figure', source }, deps.request);
    figure.notebook = deps.source;
    if (!deps.onInsert({ figure, ...(deps.targetCellId ? { targetCellId: deps.targetCellId } : {}) })) throw new Error('The active Notebook did not accept the Figure.');
    close();
    deps.toast('Figure inserted into Markdown.', 'success');
  };
  backdrop.querySelector('[data-figure-choice="canvas"]')?.addEventListener('click', () => {
    if (!deps.source) { message.textContent = 'Open a Notebook before drawing.'; return; }
    document.dispatchEvent(new CustomEvent(HC_NOTEBOOK_FIGURE_CREATE_EVENT, { detail: { notebook: deps.source, targetCellId: deps.targetCellId } }));
    close();
  });
  backdrop.querySelector('[data-figure-choice="interactive"]')?.addEventListener('click', () => {
    const button = backdrop.querySelector<HTMLButtonElement>('[data-figure-choice="interactive"]')!;
    button.disabled = true;
    void insert('html', NOTEBOOK_INTERACTIVE_FIGURE_HTML, 'Interactive · f(x) = x²').catch(error => { message.textContent = error instanceof Error ? error.message : String(error); button.disabled = false; });
  });
  backdrop.querySelector('[data-figure-insert]')?.addEventListener('click', () => {
    const kind = backdrop.querySelector<HTMLSelectElement>('#figureSourceKind')!.value as 'svg' | 'html';
    const content = backdrop.querySelector<HTMLTextAreaElement>('#figureSource')!.value;
    const caption = backdrop.querySelector<HTMLInputElement>('#figureCaption')!.value.trim();
    const button = backdrop.querySelector<HTMLButtonElement>('[data-figure-insert]')!;
    button.disabled = true;
    void insert(kind, content, caption).catch(error => { message.textContent = error instanceof Error ? error.message : String(error); button.disabled = false; });
  });
}
