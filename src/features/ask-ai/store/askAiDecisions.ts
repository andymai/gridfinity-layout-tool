import { create } from 'zustand';
import type { HistoryEntry } from '@/core/cqrs/undo/historyStore';
import type { PreviewBin } from '../utils/changePreview';

/** What the reader decided on a proposed change set, for the row that replaces its card. */
export interface Decision {
  readonly outcome: 'applied' | 'declined';
  readonly summary: string;
  /** The layout after an applied set, with the bins it added or changed marked. */
  readonly grid?: { readonly width: number; readonly depth: number };
  readonly bins?: readonly PreviewBin[];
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

// The undo step that an applied set pushed, in this page only: a reload clears Undo.
const undoSteps = new Map<string, HistoryEntry>();

export const useAskAiDecisions = create<DecisionsState>()((set, get) => ({
  decisions: typeof window === 'undefined' ? {} : readDecisions(),
  record: (callId, decision, undoStep) => {
    if (undoStep) undoSteps.set(callId, undoStep);
    const entries = Object.entries({ ...get().decisions, [callId]: decision });
    const decisions = Object.fromEntries(entries.slice(-MAX_DECISIONS));
    keepDecisions(decisions);
    set({ decisions });
  },
}));

/** The undo step of an applied set, while this page has it. */
export function undoStepOf(callId: string): HistoryEntry | undefined {
  return undoSteps.get(callId);
}
