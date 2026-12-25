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

type Ledger = Record<string, LentMargin>;

function read(): Ledger {
  const stored = loadFromLocalStorage<Ledger>(LEDGER_KEY);
  return isOk(stored) ? (stored.value ?? {}) : {};
}

export function lentMargin(id: DesignId): LentMargin | null {
  const ledger = read();
  return Object.hasOwn(ledger, id) ? ledger[id] : null;
}

/** False: the note was not stored, so a design that takes the margin could not get its own back. */
export function noteLentMargin(id: DesignId, lent: LentMargin | null): boolean {
  const { [id]: _old, ...rest } = read();
  const entries = Object.entries(rest).slice(1 - MAX_ENTRIES);
  return isOk(
    saveToLocalStorage(
      LEDGER_KEY,
      Object.fromEntries(lent === null ? entries : [...entries, [id, lent]])
    )
  );
}
