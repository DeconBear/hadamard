export interface HcSemanticBounds {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface HcSemanticNode {
  ref: string;
  role: string;
  name: string;
  visible: boolean;
  docId?: string;
  pageId?: string;
  blockId?: string;
  cellId?: string;
  text?: string;
  bounds?: HcSemanticBounds;
  state?: Record<string, string | number | boolean | null>;
}

export interface HcSemanticQuery {
  role?: string;
  name?: string;
  cellId?: string;
  pageId?: string;
  blockId?: string;
  visible?: boolean;
}

export interface HcSemanticTreeOptions extends HcSemanticQuery {
  limit?: number;
  cursor?: string;
}

export interface HcSemanticSnapshot {
  id: string;
  createdAt: number;
  revision: number;
  docId: string | null;
  pageId: string | null;
  nodes: HcSemanticNode[];
  total: number;
  nextCursor: string | null;
}

export const HC_SEMANTIC_DEFAULT_LIMIT = 200;
export const HC_SEMANTIC_MAX_LIMIT = 500;

export function findSemanticNodes(nodes: HcSemanticNode[], query: HcSemanticQuery): HcSemanticNode[] {
  const name = query.name?.trim().toLowerCase();
  return nodes.filter(node => {
    if (query.role && node.role !== query.role) return false;
    if (name && !node.name.toLowerCase().includes(name)) return false;
    if (query.cellId && node.cellId !== query.cellId) return false;
    if (query.pageId && node.pageId !== query.pageId) return false;
    if (query.blockId && node.blockId !== query.blockId) return false;
    if (query.visible !== undefined && node.visible !== query.visible) return false;
    return true;
  });
}

export function paginateSemanticNodes(nodes: HcSemanticNode[], limit = HC_SEMANTIC_DEFAULT_LIMIT, cursor = '0'): { nodes: HcSemanticNode[]; nextCursor: string | null } {
  const offset = Number(cursor);
  if (!Number.isInteger(offset) || offset < 0) throw new Error('Invalid semantic-tree cursor: ' + cursor);
  const bounded = Math.max(1, Math.min(HC_SEMANTIC_MAX_LIMIT, Math.floor(limit) || HC_SEMANTIC_DEFAULT_LIMIT));
  const page = nodes.slice(offset, offset + bounded);
  const next = offset + page.length;
  return { nodes: page, nextCursor: next < nodes.length ? String(next) : null };
}
