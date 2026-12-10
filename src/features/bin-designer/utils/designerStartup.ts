const listeners = new Set<() => void>();

/**
 * Calls `listener` each time a startup load of the designer ends. The load can
 * end with no design open, when storage fails, so the store alone does not
 * show its end.
 */
export function onDesignerStartupEnd(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function designerStartupEnded(): void {
  for (const listener of [...listeners]) listener();
}
