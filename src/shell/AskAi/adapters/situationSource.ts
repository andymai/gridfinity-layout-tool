type Subscribe = (listener: () => void) => () => void;

export const followStores =
  (...stores: readonly { readonly subscribe: Subscribe }[]): Subscribe =>
  (listener) => {
    const stops = stores.map((store) => store.subscribe(listener));
    return () => stops.forEach((stop) => stop());
  };

/** One subject from several values, which stays the same object until one of them changes. */
export function subjectOf(read: () => readonly unknown[]): () => unknown {
  let last: readonly unknown[] = [];
  return () => {
    const next = read();
    if (next.length !== last.length || next.some((value, index) => value !== last[index]))
      last = next;
    return last;
  };
}
