/** The browser's lock manager: one holder for each name, the others in turn. */
export function fakeLocks() {
  const held: { name: string }[] = [];
  const turns = new Map<string, Promise<unknown>>();

  const request = (name: string, ...rest: unknown[]): Promise<unknown> => {
    const run = rest.at(-1) as (lock: { name: string }) => Promise<unknown>;
    const hold = async (): Promise<unknown> => {
      const lock = { name };
      held.push(lock);
      try {
        return await run(lock);
      } finally {
        held.splice(held.indexOf(lock), 1);
      }
    };
    const turn = (turns.get(name) ?? Promise.resolve()).then(hold);
    turns.set(
      name,
      turn.catch(() => undefined)
    );
    return turn;
  };

  return { held, request, query: () => Promise.resolve({ held }) };
}
