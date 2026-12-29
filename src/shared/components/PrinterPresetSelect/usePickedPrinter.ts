import { useSyncExternalStore } from 'react';

const PICKED_PRINTER_KEY = 'gridfinity-printer-v1';

function readPickedPrinter(): string | null {
  try {
    return localStorage.getItem(PICKED_PRINTER_KEY);
  } catch {
    // A browser that blocks storage holds no choice.
    return null;
  }
}

const pickListeners = new Set<() => void>();

export function storePickedPrinter(presetId: string): boolean {
  try {
    localStorage.setItem(PICKED_PRINTER_KEY, presetId);
  } catch {
    // Private mode or a full quota: the caller keeps the pick in its own state.
    return false;
  }
  pickListeners.forEach((listener) => listener());
  return true;
}

function subscribePickedPrinter(listener: () => void): () => void {
  const onStorage = (event: StorageEvent) => {
    if (event.key === PICKED_PRINTER_KEY || event.key === null) listener();
  };
  pickListeners.add(listener);
  window.addEventListener('storage', onStorage);
  return () => {
    pickListeners.delete(listener);
    window.removeEventListener('storage', onStorage);
  };
}

/**
 * The preset id of the printer that this browser holds, or null. A pick in this
 * tab or another one renders the caller again. No parameters. Its effect is a
 * `storage` listener, which it removes on unmount.
 */
export function usePickedPrinter(): string | null {
  return useSyncExternalStore(subscribePickedPrinter, readPickedPrinter, () => null);
}

/**
 * True while the browser holds a chosen printer, with the updates and the
 * cleanup of `usePickedPrinter`. It stays false when the browser refuses to
 * store the pick.
 */
export function useHasPickedPrinter(): boolean {
  return usePickedPrinter() !== null;
}
