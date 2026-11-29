import { create } from 'zustand';

const APPLIED_KEY = 'gridfinity:ask-ai-applied-once';

function readApplied(): boolean {
  try {
    return globalThis.localStorage.getItem(APPLIED_KEY) === '1';
  } catch {
    return false;
  }
}

interface AskAiPrefs {
  /** The reader applied a change once on this device, so the change card no longer explains Apply. */
  readonly appliedOnce: boolean;
  readonly markApplied: () => void;
}

export const useAskAiPrefs = create<AskAiPrefs>()((set) => ({
  appliedOnce: readApplied(),
  markApplied: () => {
    try {
      globalThis.localStorage.setItem(APPLIED_KEY, '1');
    } catch {
      // A blocked store keeps the choice for this page only.
    }
    set({ appliedOnce: true });
  },
}));
