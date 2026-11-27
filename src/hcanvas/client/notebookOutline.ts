import { notebookHeadingsFromCells, type NotebookOutlineHeading } from '../notebook/outline.js';
import { htmlToMarkdown } from './markdownEditing.js';
import { esc } from './utils.js';

export interface NotebookOutlineController {
  dispose(): void;
}

function outlineEntries(cellsHost: HTMLElement): Array<{ cellId: string; headingIndex: number; level: number; text: string }> {
  const cells = cellsHost.querySelectorAll<HTMLElement>('[data-nb-cell]');
  const entries: NotebookOutlineHeading[] = [];
  cells.forEach(cell => {
    const view = cell.querySelector<HTMLElement>('[data-nb-markdown-view]');
    if (!view) return;
    const source = htmlToMarkdown(view);
    entries.push(...notebookHeadingsFromCells([{ id: cell.dataset.nbCell || '', kind: 'markdown', source }]));
  });
  return entries;
}

export function installNotebookOutline(host: HTMLElement, cellsHost: HTMLElement): NotebookOutlineController {
  const view = host.querySelector<HTMLElement>('.notebook-view');
  if (!view) return { dispose() {} };
  const shell = document.createElement('div');
  shell.className = 'nb-shell';
  const aside = document.createElement('aside');
  aside.className = 'nb-outline collapsed';
  aside.dataset.nbOutline = 'true';
  aside.setAttribute('aria-label', 'Notebook outline');
  view.replaceWith(shell);
  shell.append(aside, view);
  let disposed = false;
  let frame = 0;
  let headings: NotebookOutlineHeading[] = [];
  let activeHeadingKey = '';
  const keyOf = (heading: NotebookOutlineHeading): string => heading.cellId + ':' + heading.headingIndex;
  const syncActive = (): void => {
    aside.querySelectorAll<HTMLButtonElement>('[data-nb-heading]').forEach(button => {
      const heading = headings[Number(button.dataset.nbHeading)];
      const active = Boolean(heading && keyOf(heading) === activeHeadingKey);
      button.classList.toggle('active', active);
      if (active) button.setAttribute('aria-current', 'location'); else button.removeAttribute('aria-current');
    });
  };

  const navigate = (heading: NotebookOutlineHeading): void => {
    activeHeadingKey = keyOf(heading);
    syncActive();
    const cell = cellsHost.querySelector<HTMLElement>('[data-nb-cell="' + CSS.escape(heading.cellId) + '"]');
    const target = cell?.querySelectorAll<HTMLElement>('h1,h2,h3,h4,h5,h6')[heading.headingIndex];
    if (!target) return;
    target.scrollIntoView({ block: 'start', behavior: 'smooth' });
    target.classList.add('nb-heading-target');
    setTimeout(() => target.classList.remove('nb-heading-target'), 1000);
  };

  aside.addEventListener('click', event => {
    const toggle = (event.target as Element | null)?.closest('[data-nb-outline-toggle]');
    if (toggle) {
      const expanded = aside.classList.toggle('collapsed') === false;
      toggle.setAttribute('aria-expanded', String(expanded));
      return;
    }
    const button = (event.target as Element | null)?.closest<HTMLButtonElement>('[data-nb-heading]');
    if (!button) return;
    const heading = headings[Number(button.dataset.nbHeading)];
    if (heading) navigate(heading);
  });

  const render = (): void => {
    frame = 0;
    if (disposed) return;
    headings = outlineEntries(cellsHost);
    aside.innerHTML = '<button type="button" class="nb-outline-toggle" data-nb-outline-toggle aria-expanded="' + String(!aside.classList.contains('collapsed')) + '" aria-label="Toggle Notebook outline" title="Notebook outline"><svg viewBox="0 0 16 16" aria-hidden="true"><path d="M3 4h10M3 8h10M3 12h10"/></svg><span>Outline</span><small>' + headings.length + '</small></button>' +
      '<div class="nb-outline-body">' + (headings.length ? headings.map((heading, index) => '<button type="button" data-nb-heading="' + index + '" class="nb-outline-level-' + heading.level + '" title="Go to ' + esc(heading.text) + '"><span>' + esc(heading.text) + '</span><small>H' + heading.level + '</small></button>').join('') : '<p>No headings yet</p>') + '</div>';
    syncActive();
  };
  const schedule = (): void => { if (!frame && !disposed) frame = requestAnimationFrame(render); };
  const observer = new MutationObserver(mutations => {
    if (mutations.some(mutation => {
      const target = mutation.target;
      const element = target.nodeType === Node.TEXT_NODE ? target.parentElement : target as Element;
      return target === cellsHost || element?.closest('[data-nb-markdown-view]');
    })) schedule();
  });
  observer.observe(cellsHost, { childList: true, subtree: true, characterData: true });
  render();
  return {
    dispose() {
      disposed = true;
      if (frame) cancelAnimationFrame(frame);
      observer.disconnect();
      aside.remove();
    },
  };
}
