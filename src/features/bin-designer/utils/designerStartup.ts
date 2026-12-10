const listeners = new Set<() => void>();
let over = false;

/**
 * Calls `listener` each time a startup load of the designer ends. The load can
 * end with no design open, when storage fails, so the store alone does not
 * show its end.
 */
export function onDesignerStartupEnd(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** True while the designer is open and its startup load ended, for a caller that asks after the end. */
export function designerStartupOver(): boolean {
  return over;
}

export function designerStartupEnded(): void {
  over = true;
  for (const listener of [...listeners]) listener();
}

export function designerStartupReset(): void {
  over = false;
}
