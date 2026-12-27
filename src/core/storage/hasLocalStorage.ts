/**
 * Whether there is a localStorage to write to. A browser that blocks storage throws
 * on a read of `localStorage`: it has one, and each write to it fails. A caller that
 * gives a warning after a failed write must not take that for an absent storage.
 */
export function hasLocalStorage(): boolean {
  try {
    return typeof localStorage !== 'undefined';
  } catch {
    // See above: the write that follows fails, and the caller handles that.
    return true;
  }
}
