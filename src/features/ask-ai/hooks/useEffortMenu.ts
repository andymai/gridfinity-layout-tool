import { useState } from 'react';
import type { Exchange } from '@/agent/client/sessionTypes';
import type { EffortMenuAt } from '../components/AskAiEffortPicker';
import { refreshAskAiStatus } from '../store/askAiStore';
import { useCreditsRefresh } from './useCredits';
import { useCreditsReturn } from './useCreditsReturn';
import type { EffortNow } from './useEffort';

interface EffortMenu {
  readonly openAt: EffortMenuAt | null;
  readonly onOpenAt: (at: EffortMenuAt | null) => void;
}

/** Where the Effort menu is open, and the reads that keep its number of credits true. */
export function useEffortMenu(effort: EffortNow | null, last: Exchange | undefined): EffortMenu {
  const [openAt, setOpenAt] = useState<EffortMenuAt | null>(null);
  useCreditsRefresh(last);
  useCreditsReturn((deep) => setOpenAt(deep ? 'deep' : 'offer'));
  function onOpenAt(at: EffortMenuAt | null): void {
    setOpenAt(at);
    // Another tab can use the same credits.
    if (at !== null && effort !== null && effort.credits !== null) void refreshAskAiStatus();
  }
  return { openAt, onOpenAt };
}
