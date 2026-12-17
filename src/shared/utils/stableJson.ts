/**
 * JSON with sorted keys, so that two values that differ only in the order of
 * their keys read the same. As in JSON, an `undefined` member is left out and
 * one in a list reads as `null`.
 */
export function stableJson(value: unknown): string {
  if (value === undefined) return 'undefined';
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) {
    return `[${value.map((item) => (item === undefined ? 'null' : stableJson(item))).join(',')}]`;
  }
  const entries = Object.entries(value)
    .filter(([, item]) => item !== undefined)
    .sort(([a], [b]) => (a < b ? -1 : 1));
  return `{${entries.map(([key, item]) => `${JSON.stringify(key)}:${stableJson(item)}`).join(',')}}`;
}

/** Whether two values hold the same, whatever the order of their keys. */
export const sameJson = (a: unknown, b: unknown): boolean => stableJson(a) === stableJson(b);
