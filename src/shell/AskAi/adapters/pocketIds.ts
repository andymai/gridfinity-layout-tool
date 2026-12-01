import type { CutoutRules } from '@/agent/reader/cutoutChanges';

// A card this many calls old settled long ago, so its ids can go.
const KEPT_CALLS = 50;

/**
 * The ids that new pockets get, by call, so the card, the preview and Apply
 * name one pocket. Only the newest calls keep theirs, so a long chat holds a
 * bounded map, also for cards that the reader never applies.
 */
export function stablePocketIds(): {
  rulesFor(callId: string, base: CutoutRules): CutoutRules;
  forget(callId: string): void;
} {
  const byCall = new Map<string, string[]>();
  return {
    rulesFor(callId, base) {
      const ids = byCall.get(callId) ?? [];
      byCall.delete(callId);
      byCall.set(callId, ids);
      while (byCall.size > KEPT_CALLS) {
        const oldest = byCall.keys().next();
        if (oldest.done === true) break;
        byCall.delete(oldest.value);
      }
      let next = 0;
      const stable = (make: () => string) => (): string => {
        if (next === ids.length) ids.push(make());
        return ids[next++];
      };
      return {
        ...base,
        newId: stable(() => base.newId()),
        newSetId: stable(() => base.newSetId()),
      };
    },
    forget(callId) {
      byCall.delete(callId);
    },
  };
}
