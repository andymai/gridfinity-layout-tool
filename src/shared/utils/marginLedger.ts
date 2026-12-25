import type { DesignId, OverhangConfig } from '@/core/types';
import { isOk } from '@/core/result';
import { loadFromLocalStorage, saveToLocalStorage } from '@/core/storage/backends/localStorage';

const LEDGER_KEY = 'gridfinity-design-margins-v1';
/** The oldest go first. A design without an entry goes back to no overhang. */
const MAX_ENTRIES = 500;

/** An overhang that the drawer margin wrote into a design, and the one that it replaced. */
export interface LentMargin {
  readonly written: OverhangConfig;
  readonly previous: OverhangConfig;
}

/** A design that was copied from `of`: for bins that take a margin, or plain for bins that take none. */
export interface MarginCopy {
  readonly of: DesignId;
  readonly plain: boolean;
}

interface Note {
  readonly lent?: LentMargin;
  readonly copy?: MarginCopy;
}

type Ledger = Record<string, Note>;

function read(): Ledger {
  const stored = loadFromLocalStorage<Ledger>(LEDGER_KEY);
  return isOk(stored) ? (stored.value ?? {}) : {};
}

const noteOf = (ledger: Ledger, id: DesignId): Note =>
  Object.hasOwn(ledger, id) ? ledger[id] : {};

function write(id: DesignId, note: (old: Note) => Note): boolean {
  const ledger = read();
  const { [id]: _old, ...rest } = ledger;
  const next = note(noteOf(ledger, id));
  const entries = Object.entries(rest).slice(1 - MAX_ENTRIES);
  const kept = next.lent !== undefined || next.copy !== undefined;
  return isOk(
    saveToLocalStorage(LEDGER_KEY, Object.fromEntries(kept ? [...entries, [id, next]] : entries))
  );
}

export const lentMargin = (id: DesignId): LentMargin | null => noteOf(read(), id).lent ?? null;

/** False: the note was not stored, so a design that takes the margin could not get its own back. */
export const noteLentMargin = (id: DesignId, lent: LentMargin | null): boolean =>
  write(id, ({ copy }) => ({ copy, ...(lent === null ? {} : { lent }) }));

/** The copies that this device made, by their design id. */
export const marginCopies = (): ReadonlyMap<string, MarginCopy> =>
  new Map(
    Object.entries(read()).flatMap(([id, { copy }]) =>
      copy === undefined ? [] : [[id, copy] as const]
    )
  );

export const noteMarginCopy = (id: DesignId, copy: MarginCopy, lent: LentMargin | null): boolean =>
  write(id, () => ({ copy, ...(lent === null ? {} : { lent }) }));

export const forgetMargin = (id: DesignId): boolean => write(id, () => ({}));
