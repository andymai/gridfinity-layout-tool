/**
 * The Ko-fi asks of the app and the docs share one rule: one ask a week on a
 * device, and none for a signed-in supporter. The docs share the app's origin,
 * so both read the same keys.
 */

const ASK_KEY = 'gridfinity-kofi-ask-v1';
const QUESTIONS_KEY = 'gridfinity-ask-ai-questions-v1';
const DAY_MS = 24 * 60 * 60 * 1000;
export const KOFI_ASK_EVERY_MS = 7 * DAY_MS;

function read(key: string): Record<string, unknown> {
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(key) ?? '{}');
    return typeof parsed === 'object' && parsed !== null ? (parsed as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

function write(key: string, value: Record<string, unknown>): boolean {
  try {
    localStorage.setItem(key, JSON.stringify(value));
    return true;
  } catch {
    return false;
  }
}

const utcDay = (now: Date): string => now.toISOString().slice(0, 10);

/** Counts a new Ask AI question, and gives the count of this UTC day, this one included. */
export function countAskAiQuestion(now: Date = new Date()): number {
  const stored = read(QUESTIONS_KEY);
  const day = utcDay(now);
  const before =
    stored.day === day && typeof stored.count === 'number' && Number.isFinite(stored.count)
      ? stored.count
      : 0;
  const count = before + 1;
  write(QUESTIONS_KEY, { day, count });
  return count;
}

export function kofiAskFree(now: Date = new Date()): boolean {
  const last = read(ASK_KEY).lastAsk;
  if (typeof last !== 'number' || !Number.isFinite(last)) return true;
  // A clock set back puts the last ask in the future; the week then counts from now.
  return now.getTime() - last >= KOFI_ASK_EVERY_MS || last > now.getTime() + DAY_MS;
}

/** Takes this week's ask when it is free. Call it only at the moment an ask would show. */
export function claimKofiAsk(now: Date = new Date()): boolean {
  if (!kofiAskFree(now)) return false;
  // A claim that storage refused cannot hold the week, so it shows no ask.
  return write(ASK_KEY, { lastAsk: now.getTime() });
}

/** Signed out, offline or on any error: not a supporter. */
export async function signedInSupporter(): Promise<boolean> {
  try {
    const response = await fetch('/api/supporters/me', { credentials: 'same-origin' });
    if (!response.ok) return false;
    const body: unknown = await response.json();
    return (body as { supporter?: unknown } | null)?.supporter === true;
  } catch {
    return false;
  }
}

/**
 * Takes this week's ask and then reads the supporter status, so a supporter
 * costs one read a week. True: show the ask.
 */
export async function claimSupportAsk(
  now: Date = new Date(),
  supporter: () => Promise<boolean> = signedInSupporter
): Promise<boolean> {
  if (!claimKofiAsk(now)) return false;
  return !(await supporter());
}

/**
 * One decision for each key, so a render that repeats asks nothing again and
 * keeps the line that an earlier render showed.
 */
export function createSupportAsks(
  claim: () => Promise<boolean> = claimSupportAsk
): (key: number) => Promise<boolean> {
  const decided = new Map<number, Promise<boolean>>();
  return (key) => {
    let decision = decided.get(key);
    if (decision === undefined) {
      decision = claim().catch(() => false);
      decided.set(key, decision);
    }
    return decision;
  };
}
