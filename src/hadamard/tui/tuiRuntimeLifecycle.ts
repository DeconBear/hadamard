export function tuiErrorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
