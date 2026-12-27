/** How long a reload waits for edits to reach storage. A write that hangs must not keep the app broken. */
const SAVE_WAIT_MS = 3_000;
const MAX_ROUNDS = 5;

/**
 * Stores what is left to store, and resolves false when that failed.
 * Null when nothing is left.
 */
export type EditSaver = () => Promise<boolean> | null;

const savers = new Set<EditSaver>();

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

/** Makes a reload wait for a write under way, also when the page that started it has closed. */
export function reloadAfter(write: Promise<boolean>): void {
  const forget = saveBeforeReload(() => write);
  void write.then(forget, forget);
}

/**
 * Resolves true once no edit is left to store, and false when one could not be
 * stored or it took too long.
 */
export async function saveEdits(): Promise<boolean> {
  if (savers.size === 0) return true;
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
 */
async function saveInRounds(): Promise<boolean> {
  const failed = new Set<EditSaver>();
  for (let round = 0; round < MAX_ROUNDS; round++) {
    const saves = [...savers].filter((save) => !failed.has(save)).flatMap((save) => run(save));
    if (saves.length === 0) return failed.size === 0;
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
export async function saveEditsOrAsk(): Promise<void> {
  if (await saveEdits()) return;
  window.addEventListener('beforeunload', (event) => event.preventDefault(), { once: true });
}

/** @internal */
export function _resetSaversForTests(): void {
  savers.clear();
}
