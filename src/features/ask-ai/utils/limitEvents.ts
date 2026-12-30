import { trackAskAiLimit, trackAskAiAfterLimit } from '@/shared/analytics/posthog/events';
import type { AskAiAfterLimit, AskAiLimit } from '@/shared/analytics/posthog/events';

// The limits start again each UTC day, and one tab tells each of them once a day.
const today = (): string => new Date().toISOString().slice(0, 10);

const told = new Map<string, string>();

function firstToday(name: string): boolean {
  const day = today();
  if (told.get(name) === day) return false;
  told.set(name, day);
  return true;
}

/** The panel shows the last free questions, or that they are used up. */
export function noteLimit(limit: AskAiLimit): void {
  if (firstToday(`${limit.stage} ${limit.level}`)) trackAskAiLimit(limit);
}

/** What the reader did first after their free questions on Standard were used up. */
export function noteAfterLimit(next: AskAiAfterLimit): void {
  if (told.get('usedUp standard') === today() && firstToday('next')) trackAskAiAfterLimit(next);
}
