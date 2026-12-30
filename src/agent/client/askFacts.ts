import type { AskFacts } from '@/agent/contract/askFacts';
import type { Exchange } from './sessionTypes';

let pageLoad: string | null = null;

export function pageLoadId(newId: () => string): string {
  pageLoad ??= newId();
  return pageLoad;
}

/**
 * The analytics switch for a request, and with it on, the facts for its trace.
 * Answers on screen whose turns the panel kept, beside the turns sent, show
 * where a chat lost its turns.
 */
export function traceFields(
  analytics: boolean,
  newId: () => string,
  exchanges: readonly Exchange[],
  target: Exchange
): { analytics: boolean; client?: AskFacts } {
  if (!analytics) return { analytics };
  const earlier = exchanges.filter((item) => item !== target && !item.local);
  return {
    analytics,
    client: {
      load: pageLoadId(newId),
      ...(target.retried ? { retry: true as const } : {}),
      shown: earlier.filter((item) => item.status === 'done').length,
      stored: earlier.filter((item) => item.stored).length,
      ...target.origin,
      ...(target.asked?.start === undefined ? {} : { start: target.asked.start }),
    },
  };
}
