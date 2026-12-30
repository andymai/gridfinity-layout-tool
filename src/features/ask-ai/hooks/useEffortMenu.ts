import { useState } from 'react';
import type { Exchange } from '@/agent/client/sessionTypes';
import type { EffortMenuAt } from '../components/AskAiEffortPicker';
import { useAskAiPrefs } from '../store/askAiPrefs';
import { refreshAskAiStatus } from '../store/askAiStore';
import { noteAfterLimit } from '../utils/limitEvents';
import { useCreditsRefresh } from './useCredits';
import { useCreditsReturn } from './useCreditsReturn';
import type { EffortNow } from './useEffort';

interface EffortMenu {
  readonly openAt: EffortMenuAt | null;
  readonly onOpenAt: (at: EffortMenuAt | null) => void;
  readonly onUseQuick: () => void;
}

/** Where the Effort menu is open, and the reads that keep its numbers true. */
export function useEffortMenu(effort: EffortNow | null, last: Exchange | undefined): EffortMenu {
  const [openAt, setOpenAt] = useState<EffortMenuAt | null>(null);
  useCreditsRefresh(last);
  useCreditsReturn((deep) => setOpenAt(deep ? 'deep' : 'offer'));
  function onOpenAt(at: EffortMenuAt | null): void {
    setOpenAt(at);
    if (at === 'offer') noteAfterLimit('getCredits');
    // Another tab can use the same questions and credits.
    if (at !== null && effort !== null) void refreshAskAiStatus();
  }
  function onUseQuick(): void {
    const until = effort?.standardRest?.backAt ?? effort?.left?.until;
    if (until === undefined) return;
    useAskAiPrefs.getState().takeQuickFree(until);
    noteAfterLimit('quickForFree');
  }
  return { openAt, onOpenAt, onUseQuick };
}
