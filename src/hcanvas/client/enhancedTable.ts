export type EnhancedTableLanguage = 'en' | 'zh';

export interface EnhancedTableResult {
  element: HTMLElement;
  after: HTMLElement;
  caret: HTMLElement;
}

function emptyParagraph(doc: Document): HTMLElement {
  const p = doc.createElement('p');
  p.appendChild(doc.createElement('br'));
  return p;
}

function makeCell(doc: Document, tag: 'th' | 'td', text: string): HTMLElement {
  const cell = doc.createElement(tag);
  cell.textContent = text;
  cell.contentEditable = 'true';
  return cell;
}

function cellText(cell: HTMLTableCellElement | undefined): string {
  if (!cell) return '';
  const clone = cell.cloneNode(true) as HTMLElement;
  clone.querySelectorAll('button').forEach(button => button.remove());
  return (clone.textContent || '').trim();
}

export function createEnhancedTable(doc: Document, language: EnhancedTableLanguage): EnhancedTableResult {
  const zh = language === 'zh';
  const wrapper = doc.createElement('div');
  wrapper.className = 'hc-table-block';
  const table = doc.createElement('table');
  table.className = 'hc-enhanced-table';
  const thead = doc.createElement('thead');
  const headerRow = doc.createElement('tr');
  for (const label of zh ? ['项目', '负责人', '状态'] : ['Item', 'Owner', 'Status']) headerRow.appendChild(makeCell(doc, 'th', label));
  thead.appendChild(headerRow);
  const tbody = doc.createElement('tbody');
  for (let row = 0; row < 2; row += 1) {
    const tr = doc.createElement('tr');
    for (let col = 0; col < 3; col += 1) tr.appendChild(makeCell(doc, 'td', row === 0 && col === 0 ? (zh ? '示例任务' : 'Example task') : ''));
    tbody.appendChild(tr);
  }
  table.append(thead, tbody);
  wrapper.appendChild(table);
  installEnhancedTableChrome(wrapper, language);
  const after = emptyParagraph(doc);
  return { element: wrapper, after, caret: table.querySelector('td') as HTMLElement };
}

export function installEnhancedTableChrome(wrapper: HTMLElement, language: EnhancedTableLanguage): void {
  const doc = wrapper.ownerDocument;
  const table = wrapper.querySelector<HTMLTableElement>('table');
  if (!table) return;
  const zh = language === 'zh';
  if (!wrapper.querySelector(':scope > .hc-table-toolbar')) {
    const toolbar = doc.createElement('div');
    toolbar.className = 'hc-table-toolbar';
    toolbar.contentEditable = 'false';
    const filter = doc.createElement('input');
    filter.type = 'search';
    filter.dataset.tableFilter = 'true';
    filter.placeholder = zh ? '筛选行…' : 'Filter rows…';
    filter.setAttribute('aria-label', zh ? '筛选表格行' : 'Filter table rows');
    const actions = doc.createElement('div');
    actions.className = 'hc-table-actions';
    for (const [action, label] of [
      ['add-row', zh ? '+ 行' : '+ Row'],
      ['add-column', zh ? '+ 列' : '+ Column'],
      ['delete-row', zh ? '删除行' : 'Delete row'],
      ['delete-column', zh ? '删除列' : 'Delete column'],
    ] as const) {
      const button = doc.createElement('button');
      button.type = 'button';
      button.dataset.tableAction = action;
      button.textContent = label;
      actions.appendChild(button);
    }
    toolbar.append(filter, actions);
    wrapper.prepend(toolbar);
  }
  table.querySelectorAll('th').forEach(th => {
    if (th.querySelector(':scope > [data-table-sort]')) return;
    const button = doc.createElement('button');
    button.type = 'button';
    button.className = 'hc-table-sort';
    button.dataset.tableSort = 'true';
    button.contentEditable = 'false';
    button.textContent = '↕';
    button.title = zh ? '按此列排序' : 'Sort by this column';
    th.appendChild(button);
  });
}

function activeCell(wrapper: HTMLElement): HTMLTableCellElement | null {
  const selected = wrapper.dataset.activeCell || '';
  if (selected) {
    const cell = wrapper.querySelector<HTMLTableCellElement>('[data-cell-key="' + CSS.escape(selected) + '"]');
    if (cell) return cell;
  }
  return null;
}

function cellIndex(cell: HTMLTableCellElement): number {
  return Array.from(cell.parentElement?.children || []).indexOf(cell);
}

export function installEnhancedTables(root: HTMLElement, language: EnhancedTableLanguage, onChange: (wrapper: HTMLElement) => void): () => void {
  root.querySelectorAll<HTMLElement>('.hc-table-block').forEach(wrapper => installEnhancedTableChrome(wrapper, language));
  const onClick = (event: MouseEvent): void => {
    const target = event.target as Element | null;
    const wrapper = target?.closest<HTMLElement>('.hc-table-block');
    if (!target || !wrapper || !root.contains(wrapper)) return;
    const table = wrapper.querySelector<HTMLTableElement>('table');
    if (!table) return;
    const cell = target.closest<HTMLTableCellElement>('th, td');
    if (cell) {
      if (!cell.dataset.cellKey) cell.dataset.cellKey = 'cell_' + Math.random().toString(36).slice(2, 9);
      wrapper.dataset.activeCell = cell.dataset.cellKey;
    }
    const sortButton = target.closest<HTMLButtonElement>('[data-table-sort]');
    if (sortButton && cell) {
      event.preventDefault();
      event.stopPropagation();
      const index = cellIndex(cell);
      const tbody = table.tBodies[0];
      if (!tbody) return;
      const direction = wrapper.dataset.sortColumn === String(index) && wrapper.dataset.sortDirection === 'asc' ? 'desc' : 'asc';
      const rows = Array.from(tbody.rows);
      rows.sort((a, b) => cellText(a.cells[index]).localeCompare(cellText(b.cells[index]), undefined, { numeric: true, sensitivity: 'base' }) * (direction === 'asc' ? 1 : -1));
      rows.forEach(row => tbody.appendChild(row));
      wrapper.dataset.sortColumn = String(index);
      wrapper.dataset.sortDirection = direction;
      sortButton.textContent = direction === 'asc' ? '↑' : '↓';
      onChange(wrapper);
      return;
    }
    const actionButton = target.closest<HTMLButtonElement>('[data-table-action]');
    if (!actionButton) return;
    event.preventDefault();
    event.stopPropagation();
    const action = actionButton.dataset.tableAction;
    const tbody = table.tBodies[0] || table.createTBody();
    const columnCount = table.rows[0]?.cells.length || 1;
    const current = activeCell(wrapper);
    if (action === 'add-row') {
      const row = tbody.insertRow();
      for (let index = 0; index < columnCount; index += 1) row.appendChild(makeCell(table.ownerDocument, 'td', ''));
    } else if (action === 'add-column') {
      const headerCell = makeCell(table.ownerDocument, 'th', language === 'zh' ? '新列' : 'New column');
      table.tHead?.rows[0]?.appendChild(headerCell);
      Array.from(tbody.rows).forEach(row => row.appendChild(makeCell(table.ownerDocument, 'td', '')));
    } else if (action === 'delete-row') {
      const row = current?.closest('tr');
      const bodyRow = row?.parentElement === tbody ? row as HTMLTableRowElement : tbody.rows[tbody.rows.length - 1];
      if (bodyRow && tbody.rows.length > 1) bodyRow.remove();
    } else if (action === 'delete-column') {
      if (columnCount > 1) {
        const index = current ? cellIndex(current) : columnCount - 1;
        Array.from(table.rows).forEach(row => { if (row.cells[index]) row.deleteCell(index); });
      }
    }
    installEnhancedTableChrome(wrapper, language);
    onChange(wrapper);
  };
  const onInput = (event: Event): void => {
    const target = event.target as HTMLInputElement | null;
    if (!target?.matches('[data-table-filter]')) return;
    const wrapper = target.closest<HTMLElement>('.hc-table-block');
    const query = target.value.trim().toLowerCase();
    wrapper?.querySelectorAll<HTMLTableRowElement>('tbody tr').forEach(row => {
      row.hidden = Boolean(query && !(row.textContent || '').toLowerCase().includes(query));
    });
    event.stopPropagation();
  };
  root.addEventListener('click', onClick);
  root.addEventListener('input', onInput, true);
  return () => {
    root.removeEventListener('click', onClick);
    root.removeEventListener('input', onInput, true);
  };
}

export function serializeEnhancedTable(wrapper: HTMLElement): string {
  const clone = wrapper.cloneNode(true) as HTMLElement;
  clone.querySelectorAll('.hc-table-toolbar, [data-table-sort]').forEach(element => element.remove());
  clone.querySelectorAll('tr[hidden]').forEach(row => row.removeAttribute('hidden'));
  clone.removeAttribute('data-active-cell');
  clone.removeAttribute('data-sort-column');
  clone.removeAttribute('data-sort-direction');
  clone.querySelectorAll('[data-cell-key]').forEach(cell => cell.removeAttribute('data-cell-key'));
  return clone.outerHTML;
}
