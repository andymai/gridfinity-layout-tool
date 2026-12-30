import { useEffect, useState } from 'react';
import type { Rest } from '@/agent/client/sessionTypes';
import { useAskAiStore } from '../store/askAiStore';
import { canPay } from '../utils/effort';
import { useCredits } from './useCredits';

// setTimeout takes a signed 32-bit delay.
const LONGEST_WAIT_MS = 2 ** 31 - 1;
// The server's clock decides; a second of slack keeps the first question after the rest from a refusal.
const SLACK_MS = 1000;

interface RestNow {
  readonly resting: boolean;
  readonly rest: Rest | null;
  /** Standard has no free question now, but Quick or the reader's credits still answer. */
  readonly standardUsedUp: boolean;
}

/**
 * Whether Ask AI takes no question now, and why. The chat's own refusal is
 * newer than the status, so it wins, and it says that no level takes a free one.
 * The status can rest for Standard alone. A rest with a time ends at that time, so
 * a tab that stays open does not stay off.
 */
export function useRest(chatResting: boolean, chatRest: Rest | null): RestNow {
  const statusResting = useAskAiStore((s) => s.resting);
  const statusRest = useAskAiStore((s) => s.rest);
  const quickOpen = useAskAiStore((s) => s.quick?.open === true);
  const paying = canPay(useCredits(), 'standard');
  const rest = chatResting ? chatRest : statusRest;
  const backAt = rest?.backAt ?? null;
  const [now, setNow] = useState(() => Date.now());
  const over = backAt !== null && now >= backAt;
  useEffect(() => {
    // Not after the end: the record of the rest stays, and each wake would schedule the next.
    if (backAt === null || over) return undefined;
    const wait = Math.min(Math.max(0, backAt - Date.now() + SLACK_MS), LONGEST_WAIT_MS);
    const timer = setTimeout(() => setNow(Date.now()), wait);
    return () => clearTimeout(timer);
  }, [backAt, now, over]);
  const resting = !over && (chatResting || statusResting);
  const standardUsedUp = resting && (paying || (!chatResting && quickOpen));
  if (!resting || standardUsedUp) return { resting: false, rest: null, standardUsedUp };
  return { resting, rest, standardUsedUp };
}
