/**
 * The account's entries of one kind, with the deleted items at the end. The
 * layout on screen makes way for a delete only when another layout can open,
 * and that one can be new in the same list.
 */
export function deletesLast<T extends { readonly deletedAt?: number }>(
  remote: Record<string, T>
): [string, T][] {
  const entries = Object.entries(remote);
  return [
    ...entries.filter(([, entry]) => entry.deletedAt === undefined),
    ...entries.filter(([, entry]) => entry.deletedAt !== undefined),
  ];
}
