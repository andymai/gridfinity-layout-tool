import type { Point } from '@/shared/scanTrace';

const keys = new WeakMap<readonly Point[], number>();
let next = 0;

/**
 * A React key for a tool, from its traced outline and not its place in the
 * list. State such as a length being typed then stays with its tool when the
 * list changes order, and goes when another trace takes the tool's place.
 */
export function outlineKey(outline: readonly Point[]): number {
  let key = keys.get(outline);
  if (key === undefined) {
    key = next++;
    keys.set(outline, key);
  }
  return key;
}
