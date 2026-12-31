import { useEffect, useState } from 'react';

// setTimeout takes a signed 32-bit delay.
const LONGEST_WAIT_MS = 2 ** 31 - 1;
// The server's clock decides; a second of slack keeps the first question after the time from a refusal.
const SLACK_MS = 1000;

/** Whether a time in epoch ms is over. It turns true at that time, so a tab that stays open does not stay behind. */
export function usePassed(at: number | null): boolean {
  const [now, setNow] = useState(() => Date.now());
  const passed = at !== null && now >= at;
  useEffect(() => {
    // Not after the time: a record of it can stay, and each wake would schedule the next.
    if (at === null || passed) return undefined;
    const wait = Math.min(Math.max(0, at - Date.now() + SLACK_MS), LONGEST_WAIT_MS);
    const timer = setTimeout(() => setNow(Date.now()), wait);
    return () => clearTimeout(timer);
  }, [at, now, passed]);
  return passed;
}
