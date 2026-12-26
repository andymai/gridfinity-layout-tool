import { create } from 'zustand';
import type { HistoryEntry } from '@/core/cqrs/undo/historyStore';
import { isAppDataCleared } from '@/core/storage/dataCleared';
import type { Layout } from '@/core/types';
import type { DesignRef } from '../adapter';
import type { PreviewBin } from '../utils/changePreview';
import type { SettingRowGroup } from '../utils/settingRows';

/** The settings that a card listed, with the design or the layout whose controls they name. */
export type DecisionRows =
  | {
      readonly tool: 'designer';
      readonly design: DesignRef;
      readonly groups: readonly SettingRowGroup[];
    }
  | {
      readonly tool: 'baseplate';
      readonly layoutId: string;
      readonly groups: readonly SettingRowGroup[];
    };

/** What the reader decided on a proposed change set, for the row that replaces its card. */
export interface Decision {
  readonly outcome: 'applied' | 'declined';
  readonly summary: string;
  /** The layout after an applied set, with the bins it added or changed marked. */
  readonly grid?: { readonly width: number; readonly depth: number };
  readonly bins?: readonly PreviewBin[];
  /**
   * A change whose Undo its own owner keeps: the open bin design, or the
   * appearance settings. An export opened a window, a report went out, and a
   * saved item was made or opened, which no Undo takes back.
   */
  readonly tool?: 'design' | 'appearance' | 'rename' | 'items' | 'delete' | 'export' | 'report';
  /** The change made a new design, which no Undo takes back. */
  readonly created?: boolean;
  /** A report that may have arrived. */
  readonly unconfirmed?: true;
  readonly rows?: DecisionRows;
  /** The items that a rename or a delete card did not get to, after a write failed or Stop. */
  readonly unsaved?: readonly string[];
}

// Kept per tab like the chat, so the rows stay after a reload. Each call id is unique.
const DECISIONS_KEY = 'gridfinity:ask-ai-decisions';
const MAX_DECISIONS = 40;

function readDecisions(): Record<string, Decision> {
  try {
    const stored: unknown = JSON.parse(window.sessionStorage.getItem(DECISIONS_KEY) ?? '{}');
    return typeof stored === 'object' && stored !== null
      ? (stored as Record<string, Decision>)
      : {};
  } catch {
    return {};
  }
}

function keepDecisions(decisions: Record<string, Decision>): void {
  if (isAppDataCleared()) return;
  try {
    window.sessionStorage.setItem(DECISIONS_KEY, JSON.stringify(decisions));
  } catch {
    // A full or blocked store keeps the rows for this page only.
  }
}

interface DecisionsState {
  /** By the id of the propose_changes call. */
  readonly decisions: Readonly<Record<string, Decision>>;
  readonly record: (callId: string, decision: Decision, undoStep?: HistoryEntry) => void;
}

// The layout before each applied set, in this page only: a reload clears Undo.
// Undo and Redo rebuild the history entries, but each entry keeps this
// snapshot, so the snapshot, not the entry, tells whether the set is on top.
const undoSteps = new Map<string, Layout>();

export const useAskAiDecisions = create<DecisionsState>()((set, get) => ({
  decisions: typeof window === 'undefined' ? {} : readDecisions(),
  record: (callId, decision, undoStep) => {
    if (undoStep) undoSteps.set(callId, undoStep.layout);
    const entries = Object.entries({ ...get().decisions, [callId]: decision });
    const decisions = Object.fromEntries(entries.slice(-MAX_DECISIONS));
    // Each kept snapshot holds a whole layout, so it goes with its row.
    for (const id of undoSteps.keys()) if (!(id in decisions)) undoSteps.delete(id);
    keepDecisions(decisions);
    set({ decisions });
  },
}));

/** The layout before an applied set, which its undo step restores, while this page has it. */
export function undoStepOf(callId: string): Layout | undefined {
  return undoSteps.get(callId);
}
