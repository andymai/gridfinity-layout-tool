import { useEffect, useState } from 'react';
import type { Rest } from '@/agent/client/sessionTypes';
import { useAskAiStore } from '../store/askAiStore';

// setTimeout takes a signed 32-bit delay.
const LONGEST_WAIT_MS = 2 ** 31 - 1;
// The server's clock decides; a second of slack keeps the first question after the rest from a refusal.
const SLACK_MS = 1000;

/**
 * Whether Ask AI takes no question now, and why. The chat's own refusal is
 * newer than the status of the page load, so it wins. A rest with a time ends
 * at that time, so a tab that stays open does not stay off.
 */
export function useRest(
  chatResting: boolean,
  chatRest: Rest | null
): { readonly resting: boolean; readonly rest: Rest | null } {
  const statusResting = useAskAiStore((s) => s.resting);
  const statusRest = useAskAiStore((s) => s.rest);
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
  if (over || (!chatResting && !statusResting)) return { resting: false, rest: null };
  return { resting: true, rest };
}
