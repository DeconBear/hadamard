export interface WorkspaceViewMount {
  flush?(): Promise<void> | void;
  dispose?(): void;
  isDirty?(): boolean;
}

export class WorkspaceViewLifecycle {
  private readonly mounted = new Map<string, WorkspaceViewMount>();

  track(id: string, mount: WorkspaceViewMount): void {
    this.mounted.set(id, mount);
  }

  async flush(id: string): Promise<void> {
    await this.mounted.get(id)?.flush?.();
  }

  isDirty(id: string): boolean {
    return this.mounted.get(id)?.isDirty?.() === true;
  }

  dispose(id: string): void {
    const mount = this.mounted.get(id);
    if (!mount) return;
    try { void Promise.resolve(mount.flush?.()).catch(() => undefined); } catch { /* view cleanup is best-effort */ }
    try { mount.dispose?.(); } catch { /* view cleanup is best-effort */ }
    this.mounted.delete(id);
  }
}
