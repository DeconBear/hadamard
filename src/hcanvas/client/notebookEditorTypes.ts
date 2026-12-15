import type { NotebookEditorData } from '../notebook/types.js';
import type { KernelDescriptor, KernelManager, KernelScope } from './kernelManager.js';
import type { HcDocument, HcPage } from '../types.js';

export interface NotebookEditorOptions {
  host: HTMLElement;
  title: string;
  subtitle: string;
  kernels: KernelDescriptor[];
  scope: KernelScope;
  source?: import('../agent/selectionTypes.js').HcSelectionSource & { document?: HcDocument | null; activePage?: HcPage | null; windowSessionId?: string; workspace?: string };
  data: NotebookEditorData;
  request<T = Record<string, unknown>>(pathname: string, init?: RequestInit): Promise<T>;
  getKernelManager(): KernelManager | null;
  getKernels?(): KernelDescriptor[];
  getKernelChoices?(): KernelDescriptor[];
  onManageKernels?(): void;
  exportIncludeOutputs?: boolean;
  persist(data: NotebookEditorData): Promise<void>;
  persistOutputs?(data: NotebookEditorData): void;
  onSaveConflict?(error: unknown): void;
  onAddToCanvas?(cellId: string): void;
  onCellChange?(cellId?: string): void;
  initialFocusCellId?: string;
  /** Rename the backing page/file. Omit to render the title read-only. */
  onRename?(name: string): Promise<boolean> | boolean;
  toast(message: string, kind?: 'info' | 'success' | 'error'): void;
}

export interface NotebookEditorHandle {
  dispose(): void;
  flush(force?: boolean): Promise<void>;
  isDirty(): boolean;
  runAll(): Promise<void>;
  /** Keep the toolbar title in sync when the page is renamed elsewhere (F2/Inspector). */
  setTitle?(name: string): void;
}
