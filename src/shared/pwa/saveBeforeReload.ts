/** How long a reload waits for edits to reach storage. A write that hangs must not keep the app broken. */
const SAVE_WAIT_MS = 3_000;
const MAX_ROUNDS = 5;

/**
 * Stores what is left to store, and resolves false when that failed.
 * Null when nothing is left.
 */
export type EditSaver = () => Promise<boolean> | null;

const savers = new Set<EditSaver>();
/** Items whose newest write did not reach storage. */
const unsaved = new Set<string>();
/** The newest write of each item. Only this one says whether the item is stored. */
const newest = new Map<string, Promise<boolean>>();

/**
 * Runs `save` before the app reloads itself. An autosave writes an edit a moment
 * after it was made, so without this the reload would take that edit away.
 */
export function saveBeforeReload(save: EditSaver): () => void {
  savers.add(save);
  return () => {
    savers.delete(save);
  };
}

/**
 * Makes a reload wait for a write of `item` under way, also when the page that
 * started it has closed. After a failure `item` counts as unsaved until a later
 * write of it is stored. The failed write itself is not repeated here: storage
 * can hold newer data by then. `item` is null when the page shows what storage
 * holds after a failure, so nothing on screen would be lost.
 */
export function reloadAfter(item: string | null, write: Promise<boolean>): void {
  if (item !== null) {
    unsaved.delete(item);
    newest.set(item, write);
  }
  const forget = saveBeforeReload(() => write);
  const settle = (isStored: boolean): void => {
    forget();
    if (item === null || newest.get(item) !== write) return;
    newest.delete(item);
    if (!isStored) unsaved.add(item);
  };
  void write.then(settle, () => settle(false));
}

/** For items that the person deleted: a write of them that failed, or fails later, loses nothing. */
export function forgetUnsaved(...items: readonly string[]): void {
  for (const item of items) {
    unsaved.delete(item);
    newest.delete(item);
  }
}

/**
 * Resolves true once no edit is left to store, and false when one could not be
 * stored or it took too long.
 */
export async function saveEdits(): Promise<boolean> {
  if (savers.size === 0) return unsaved.size === 0;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<boolean>((resolve) => {
    timer = setTimeout(() => resolve(false), SAVE_WAIT_MS);
  });
  const saved = await Promise.race([saveInRounds(), timeout]);
  clearTimeout(timer);
  return saved;
}

/**
 * The app stays live meanwhile, and one save can lead to another: a stored design
 * resizes its bins in the layout. So only a round with nothing to store ends it.
 * Each round is a task of its own, because a saver knows of an edit only once
 * React has run the effects that follow it.
 */
async function saveInRounds(): Promise<boolean> {
  const failed = new Set<EditSaver>();
  for (let round = 0; round < MAX_ROUNDS; round++) {
    await new Promise((resolve) => setTimeout(resolve, 0));
    const saves = [...savers].filter((save) => !failed.has(save)).flatMap((save) => run(save));
    if (saves.length === 0) return failed.size === 0 && unsaved.size === 0;
    for (const { save, isStored } of await Promise.all(saves)) if (!isStored) failed.add(save);
  }
  return false;
}

function run(save: EditSaver): Promise<{ save: EditSaver; isStored: boolean }>[] {
  const outcome = (isStored: boolean): { save: EditSaver; isStored: boolean } => ({
    save,
    isStored,
  });
  try {
    const saving = save();
    return saving === null ? [] : [saving.then(outcome, () => outcome(false))];
  } catch {
    return [Promise.resolve(outcome(false))];
  }
}

/** For a reload that a person starts: the browser asks first when an edit could not be stored. */
export async function saveEditsOrAsk(staysOpen: () => boolean = () => false): Promise<void> {
  const isSaved = await saveEdits();
  if (!isSaved && !staysOpen()) askBeforeReload();
}

export function askBeforeReload(): void {
  window.addEventListener('beforeunload', (event) => event.preventDefault(), { once: true });
}

/** @internal */
export function _resetSaversForTests(): void {
  savers.clear();
  unsaved.clear();
  newest.clear();
}
