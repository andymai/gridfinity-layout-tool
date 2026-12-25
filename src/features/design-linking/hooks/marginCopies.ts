import { commandBus, createCommand } from '@/core/cqrs';
import { createLogger } from '@/core/logger';
import { isErr, isOk } from '@/core/result';
import { useLayoutStore } from '@/core/store';
import type { BinId, DesignId, OverhangConfig } from '@/core/types';
import {
  deleteDesign,
  isEditedInDesigner,
  loadDesign,
  registerDesign,
  removeRegistryEntry,
  saveDesign,
} from '@/features/bin-designer';
import type { BinParams, SavedDesign } from '@/features/bin-designer';
import { pairPartner } from '@/shared/utils/binPairs';
import { forgetMargin, marginCopies, noteMarginCopy } from '@/shared/utils/marginLedger';
import { sameJson } from '@/shared/utils/stableJson';
import type { MarginWant } from '../domain/marginWants';
import { heldBy, liveWants, stillWanted } from './marginTask';
import type { MarginTask } from './marginTask';

const logger = createLogger('marginCopies');

const withoutNumber = (name: string): string => name.replace(/ \d+$/, '');

const isEdgeName = (name: string, nameCopy: (name: string) => string): boolean =>
  withoutNumber(name).endsWith(nameCopy(''));

/** The name for a copy of a design, which can be such a copy itself. */
const copyNameOf = (name: string, nameCopy: (name: string) => string): string =>
  isEdgeName(name, nameCopy) ? withoutNumber(name) : nameCopy(name);

/** The name for a copy without the margin: the original's, for a design that is a copy itself. */
const plainNameOf = (name: string, nameCopy: (name: string) => string): string =>
  isEdgeName(name, nameCopy) ? withoutNumber(name).slice(0, -nameCopy('').length) : name;

function freeName(name: string, taken: ReadonlySet<string>): string {
  if (!taken.has(name)) return name;
  let next = 2;
  while (taken.has(`${name} ${next}`)) next += 1;
  return `${name} ${next}`;
}

/** The margin that a copy is for. Null: the copy is for the bins that need none. */
export type CopyMargin = MarginWant['overhang'];

export interface Copy {
  readonly margin: CopyMargin;
  readonly id: DesignId;
  readonly isNew: boolean;
}

/**
 * The original or another copy of it with these params, which every bin here uses with the same
 * margin, or else a new copy. A design that only happens to match is another project of the person.
 */
async function copyFor(
  { design, layoutId, nameCopy }: MarginTask,
  margin: CopyMargin,
  previous: OverhangConfig,
  library: readonly SavedDesign[],
  taken: Set<string>
): Promise<Copy | null> {
  const copies = marginCopies();
  const originalOf = (id: DesignId): DesignId => copies.get(id)?.of ?? id;
  const original = originalOf(design.id);
  const params: BinParams = { ...design.params, overhang: margin ?? previous };
  const match = library.find(
    (other) =>
      other.id !== design.id &&
      originalOf(other.id) === original &&
      sameJson(other.params, params) &&
      (liveWants(layoutId, other.id) ?? []).every(
        (want) => (want.overhang === null) === (margin === null)
      )
  );
  if (match !== undefined) return { margin, id: match.id, isNew: false };
  const name = freeName((margin === null ? plainNameOf : copyNameOf)(design.name, nameCopy), taken);
  const saved = await saveDesign({
    name,
    params,
    thumbnail: null,
    exportFileNameConfig: design.exportFileNameConfig,
    tags: design.tags,
    lineage: design.lineage,
  });
  if (isErr(saved)) {
    logger.warn('Copying a design for the drawer margin failed', { error: saved.error });
    return null;
  }
  const registered = registerDesign(saved.value);
  const copy: Copy = { margin, id: saved.value.id, isNew: true };
  const lent = margin === null ? null : { written: margin, previous };
  if (
    isErr(registered) ||
    !noteMarginCopy(copy.id, { of: original, plain: margin === null }, lent)
  ) {
    await dropCopies([copy]);
    return null;
  }
  taken.add(name);
  return copy;
}

async function dropCopies(copies: readonly Copy[]): Promise<void> {
  for (const { id, isNew } of copies) {
    if (!isNew) continue;
    forgetMargin(id);
    if (isOk(await deleteDesign(id))) removeRegistryEntry(id);
  }
}

// A cascade adds no undo step, so one Undo takes back the click and this link.
const link = (id: BinId, design: DesignId): void => {
  commandBus.dispatch(
    createCommand('bin.update', { id, updates: { linkedDesignId: design } }, { source: 'cascade' })
  );
};

/**
 * Links the bins that want each margin to its copy. Null, with no copy kept: the bins or the design
 * changed, or a copy could not be stored.
 */
export async function moveToCopies(
  task: MarginTask,
  margins: readonly CopyMargin[],
  previous: OverhangConfig,
  library: readonly SavedDesign[]
): Promise<readonly Copy[] | null> {
  const { design, layoutId } = task;
  if (await isEditedInDesigner(design)) return null;
  const taken = new Set(library.map(({ name }) => name));
  const copies: Copy[] = [];
  for (const margin of margins) {
    const copy = await copyFor(task, margin, previous, library, taken);
    if (copy !== null) copies.push(copy);
  }
  // Another tab can save the design while the copies are made of what was read.
  const stored = await loadDesign(design.id);
  const edited =
    !isOk(stored) ||
    !sameJson(stored.value.params, design.params) ||
    (await isEditedInDesigner(design));
  if (copies.length < margins.length || edited || !stillWanted(task)) {
    await dropCopies(copies);
    return null;
  }
  const { bins } = useLayoutStore.getState().layout;
  for (const { binId, overhang } of heldBy(design, liveWants(layoutId, design.id) ?? [])) {
    const copy = copies.find((made) => sameJson(made.margin, overhang));
    if (copy === undefined) continue;
    link(binId, copy.id);
    // The rest of a knife block prints from the block's design.
    const block = bins.find((bin) => bin.id === binId);
    const rest = block && pairPartner(block, bins);
    if (rest?.pairRole === 'rest' && rest.linkedDesignId === design.id) link(rest.id, copy.id);
  }
  return copies;
}
