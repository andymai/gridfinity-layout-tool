/**
 * Deep equality of plain data. An absent key equals an undefined one, as both
 * do in saved JSON.
 */
export function isSameValue(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true;
  if (typeof a !== 'object' || typeof b !== 'object' || a === null || b === null) return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  if (Array.isArray(a) && a.length !== (b as unknown[]).length) return false;
  return (
    Object.keys(a).every((key) => isSameValue(ownValue(a, key), ownValue(b, key))) &&
    Object.keys(b).every((key) => Object.hasOwn(a, key) || ownValue(b, key) === undefined)
  );
}

/** A custom property can have the name of an inherited one, such as `toString`. */
function ownValue(object: object, key: string): unknown {
  return Object.hasOwn(object, key) ? (object as Record<string, unknown>)[key] : undefined;
}
