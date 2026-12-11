import type { HcOp } from './types.js';

export function summarizeHcOps(ops: readonly HcOp[]): string[] {
  return ops.map(op => {
    switch (op.op) {
      case 'add_page': return 'Add page “' + op.page.name + '”';
      case 'update_page': return 'Update page ' + op.pageId + (op.patch.name ? ' → “' + op.patch.name + '”' : '');
      case 'delete_page': return 'Delete page ' + op.pageId;
      case 'add_block': return 'Add ' + op.block.type + ' block to page ' + op.pageId;
      case 'update_block': return 'Update ' + op.blockId + ' on page ' + op.pageId;
      case 'delete_block': return 'Delete block ' + op.blockId + ' from page ' + op.pageId;
      case 'set_page_html': return 'Replace HTML on page ' + op.pageId;
      case 'set_page_markdown': return 'Replace Markdown on page ' + op.pageId;
      case 'set_block_html': return 'Replace HTML in block ' + op.blockId;
      case 'set_block_text': return 'Replace text in block ' + op.blockId;
      case 'set_block_markdown': return 'Replace Markdown in block ' + op.blockId;
      case 'set_block_code': return 'Replace code in block ' + op.blockId;
      case 'html_patch': return 'Patch HTML on page ' + op.pageId + ' (' + op.patches.length + ' edits)';
      case 'reorder_block': return 'Move block ' + op.blockId + ' ' + op.direction;
      case 'reorder_page': return 'Move page ' + op.pageId + ' ' + op.direction;
      default: return 'Apply ' + (op as { op: string }).op;
    }
  });
}

export function summarizeNotebookOps(ops: ReadonlyArray<Record<string, unknown>>): string[] {
  return ops.map(op => {
    const name = String(op.op || 'notebook op');
    const cellId = String(op.cellId || op.targetCellId || '');
    if (name === 'insert_cell') {
      const cell = op.cell && typeof op.cell === 'object' ? op.cell as Record<string, unknown> : {};
      return 'Insert ' + (cell.kind === 'code' ? 'code' : 'markdown') + ' cell' + (cell.id ? ' ' + String(cell.id) : '');
    }
    if (name === 'update_cell') return 'Update cell ' + cellId;
    if (name === 'delete_cell') return 'Delete cell ' + cellId;
    if (name === 'upsert_figure') return 'Upsert figure in cell ' + cellId;
    return 'Apply ' + name + (cellId ? ' to cell ' + cellId : '');
  });
}
