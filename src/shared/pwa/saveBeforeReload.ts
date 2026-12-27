/** How long a reload waits for edits to reach storage. A write that hangs must not keep the app broken. */
const SAVE_WAIT_MS = 3_000;

const savers = new Set<() => Promise<unknown>>();

/**
 * Runs `save` before the app reloads itself. An autosave writes an edit a moment
 * after it was made, so without this the reload would take that edit away.
 */
export function saveBeforeReload(save: () => Promise<unknown>): () => void {
  savers.add(save);
  return () => {
    savers.delete(save);
  };
}

/** Resolves once every saver ended, or after a few seconds. A failed save does not reject. */
export async function saveEdits(): Promise<void> {
  if (savers.size === 0) return;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<void>((resolve) => {
    timer = setTimeout(resolve, SAVE_WAIT_MS);
  });
  // `async` turns a saver that throws at once into a rejection.
  await Promise.race([Promise.allSettled([...savers].map(async (save) => save())), timeout]);
  clearTimeout(timer);
}

/** @internal */
export function _resetSaversForTests(): void {
  savers.clear();
}
