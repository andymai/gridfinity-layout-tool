import { commandBus, createCommand } from '@/core/cqrs';
import { createLogger } from '@/core/logger';
import { isErr, isOk } from '@/core/result';
import { loadLayoutAsync } from '@/core/storage';
import { useLayoutStore, useLibraryStore } from '@/core/store';
import type { DesignId, LayoutEntry, LayoutId, OverhangConfig } from '@/core/types';
import {
  deleteDesign,
  listDesigns,
  loadDesign,
  registerDesign,
  removeRegistryEntry,
  saveDesign,
  writeOverDesign,
} from '@/features/bin-designer';
import type { BinParams, SavedDesign } from '@/features/bin-designer';
import { sameJson, stableJson } from '@/shared/utils/stableJson';
import { lentMargin, noteLentMargin } from '@/shared/utils/marginLedger';
import type { LentMargin } from '@/shared/utils/marginLedger';
import { marginWants, marginsKey, movedDesigns } from '../domain/marginWants';
import type { MarginWant, MarginWants } from '../domain/marginWants';

const logger = createLogger('followMargin');

const NO_OVERHANG: OverhangConfig = { left: 0, right: 0, front: 0, back: 0, feet: false };

export interface MarginOutcome {
  /** The names of the designs whose bins moved to a copy. */
  readonly copied: readonly string[];
  /** Designs that changed meanwhile, here or in the open editor, so they need another try. */
  readonly waiting: readonly DesignId[];
}

interface Followed {
  readonly copied: boolean;
  readonly waiting: boolean;
}
type BinDesign = SavedDesign & { readonly params: BinParams };

interface Task {
  readonly design: BinDesign;
  readonly wants: readonly MarginWant[];
  readonly layoutId: LayoutId;
  readonly nameCopy: (name: string) => string;
}

/** What the bins on screen want from the design now, or null once its layout closed. */
function liveWants(layoutId: LayoutId, id: DesignId): readonly MarginWant[] | null {
  const { activeLayoutId, layout } = useLayoutStore.getState();
  return activeLayoutId === layoutId ? (marginWants(layout).get(id) ?? []) : null;
}

const stillWanted = ({ design, wants, layoutId }: Task): boolean => {
  const live = liveWants(layoutId, design.id);
  return live !== null && marginsKey(live) === marginsKey(wants);
};

const storedLinks = new Map<
  LayoutId,
  { readonly modifiedAt: number; readonly links: ReadonlySet<DesignId> }
>();

async function linksOf(entry: LayoutEntry): Promise<ReadonlySet<DesignId>> {
  const cached = storedLinks.get(entry.id);
  if (cached?.modifiedAt === entry.modifiedAt) return cached.links;
  const layout = await loadLayoutAsync(entry.id);
  const links = new Set(
    (layout?.bins ?? []).flatMap((bin) => (bin.linkedDesignId ? [bin.linkedDesignId] : []))
  );
  storedLinks.set(entry.id, { modifiedAt: entry.modifiedAt, links });
  return links;
}

async function inAnotherLayout(
  id: DesignId,
  layoutId: LayoutId,
  matches: (entry: LayoutEntry) => boolean | Promise<boolean>
): Promise<boolean> {
  for (const entry of useLibraryStore.getState().library.entries) {
    if (entry.id !== layoutId && (await linksOf(entry)).has(id) && (await matches(entry))) {
      return true;
    }
  }
  return false;
}

const usedInAnotherLayout = (id: DesignId, layoutId: LayoutId): Promise<boolean> =>
  inAnotherLayout(id, layoutId, () => true);

/** A copy of a layout extends the same designs, so what is lent here can be lent there too. */
const extendedInAnotherLayout = (id: DesignId, layoutId: LayoutId): Promise<boolean> =>
  inAnotherLayout(id, layoutId, async (entry) => {
    const layout = await loadLayoutAsync(entry.id);
    const wants = layout ? marginWants(layout).get(id) : undefined;
    return (wants ?? []).some((want) => want.overhang !== null);
  });

/** The overhang that the margin wrote into this design, while the design still has it. */
function lentTo(design: BinDesign, before: readonly MarginWant[]): LentMargin | null {
  const own = design.params.overhang;
  const noted = lentMargin(design.id);
  if (noted !== null && sameJson(own, noted.written)) return noted;
  // A design made before these notes, or on another device, has none.
  const made = before.some((want) => want.overhang !== null && sameJson(own, want.overhang));
  return made && own !== undefined ? { written: own, previous: NO_OVERHANG } : null;
}

const extendedOf = (wants: readonly MarginWant[]): OverhangConfig[] => [
  ...new Map(
    wants.flatMap(({ overhang }) =>
      overhang === null ? [] : [[stableJson(overhang), overhang] as const]
    )
  ).values(),
];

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
type CopyMargin = MarginWant['overhang'];

interface Copy {
  readonly margin: CopyMargin;
  readonly id: DesignId;
  readonly isNew: boolean;
}

/**
 * A design with these params that every bin here uses with the same margin, or a new one. A design
 * that only happens to match is another project of the person, so its name must match too.
 */
async function copyFor(
  { design, layoutId, nameCopy }: Task,
  margin: CopyMargin,
  previous: OverhangConfig,
  library: readonly SavedDesign[],
  taken: Set<string>
): Promise<Copy | null> {
  const params: BinParams = { ...design.params, overhang: margin ?? previous };
  const copyName = (margin === null ? plainNameOf : copyNameOf)(design.name, nameCopy);
  const match = library.find(
    (other) =>
      other.id !== design.id &&
      other.variantOf === undefined &&
      (other.name === copyName || withoutNumber(other.name) === copyName) &&
      sameJson(other.params, params) &&
      (liveWants(layoutId, other.id) ?? []).every(
        (want) => (want.overhang === null) === (margin === null)
      )
  );
  if (match !== undefined) return { margin, id: match.id, isNew: false };
  const name = freeName(copyName, taken);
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
  registerDesign(saved.value);
  const copy: Copy = { margin, id: saved.value.id, isNew: true };
  if (margin !== null && !noteLentMargin(copy.id, { written: margin, previous })) {
    await dropCopies([copy]);
    return null;
  }
  taken.add(name);
  return copy;
}

async function dropCopies(copies: readonly Copy[]): Promise<void> {
  for (const { id, isNew } of copies) {
    if (!isNew) continue;
    noteLentMargin(id, null);
    if (isOk(await deleteDesign(id))) removeRegistryEntry(id);
  }
}

/**
 * Links the bins that want each margin to its copy. Null, with no copy kept: the bins changed, or
 * a copy could not be stored.
 */
async function moveToCopies(
  task: Task,
  margins: readonly CopyMargin[],
  previous: OverhangConfig,
  library: readonly SavedDesign[]
): Promise<readonly Copy[] | null> {
  const taken = new Set(library.map((design) => design.name));
  const copies: Copy[] = [];
  for (const margin of margins) {
    const copy = await copyFor(task, margin, previous, library, taken);
    if (copy !== null) copies.push(copy);
  }
  if (copies.length < margins.length || !stillWanted(task)) {
    await dropCopies(copies);
    return null;
  }
  for (const { binId, overhang } of liveWants(task.layoutId, task.design.id) ?? []) {
    const copy = copies.find((made) => sameJson(made.margin, overhang));
    if (copy === undefined) continue;
    // A cascade adds no undo step, so one Undo takes back the click and this link.
    commandBus.dispatch(
      createCommand(
        'bin.update',
        { id: binId, updates: { linkedDesignId: copy.id } },
        { source: 'cascade' }
      )
    );
  }
  return copies;
}

async function writeOverhang(
  task: Task,
  overhang: OverhangConfig,
  lent: LentMargin | null
): Promise<boolean> {
  const { design, layoutId } = task;
  if (liveWants(layoutId, design.id) === null) return false;
  const noted = lentMargin(design.id);
  // The note goes first: once the design changed, its old overhang is only in the note.
  if (lent !== null && !noteLentMargin(design.id, lent)) return false;
  const written = await writeOverDesign(design, { ...design.params, overhang });
  if (written === null) {
    if (lent !== null) noteLentMargin(design.id, noted);
    return false;
  }
  if (lent === null) noteLentMargin(design.id, null);
  return true;
}

async function followDesign(task: Task, before: readonly MarginWant[]): Promise<Followed> {
  const { design, wants, layoutId, nameCopy } = task;
  const own = design.params.overhang ?? NO_OVERHANG;
  const lent = lentTo(design, before);
  const previous = lent?.previous ?? own;
  const margins = extendedOf(wants);
  const fits = (overhang: OverhangConfig): boolean => sameJson(overhang, own);
  const outcome = (written: boolean, copied = false): Followed => ({ copied, waiting: !written });

  if (margins.length === 0 && lent === null) return outcome(true);
  // With no bin left here, a copy keeps its margin: the next extend looks for it.
  if (wants.length === 0 && isEdgeName(design.name, nameCopy)) return outcome(true);
  const alone = margins.length > 0 && wants.every((want) => want.overhang !== null);
  const keepsMargin =
    !alone && lent !== null && (await extendedInAnotherLayout(design.id, layoutId));
  if (wants.length === 0 && keepsMargin) return outcome(true);
  if (margins.length === 0 && lent !== null && !keepsMargin) {
    return outcome(await writeOverhang(task, lent.previous, null));
  }

  const listed = await listDesigns();
  if (isErr(listed)) return outcome(false);
  if (keepsMargin) {
    const away = [null, ...margins.filter((overhang) => !fits(overhang))];
    const copies = await moveToCopies(task, away, previous, listed.value);
    return outcome(
      copies !== null,
      copies?.some((copy) => copy.isNew || copy.margin !== null)
    );
  }
  const wanted = alone ? (margins.find(fits) ?? margins[0]) : null;
  const isShared = async (): Promise<boolean> =>
    design.variantOf !== undefined ||
    listed.value.some((other) => other.variantOf === design.id) ||
    (await usedInAnotherLayout(design.id, layoutId));
  const keeper = wanted !== null && (fits(wanted) || !(await isShared())) ? wanted : null;
  // The bins that need no margin must not print with the one that this design was lent.
  const returned = !alone && lent !== null ? lent : null;
  const toCopy = margins.filter(
    (overhang) => overhang !== keeper && (returned !== null || !fits(overhang))
  );
  const copied = toCopy.length > 0;
  if (copied && (await moveToCopies(task, toCopy, previous, listed.value)) === null) {
    return outcome(false);
  }
  if (returned !== null) return outcome(await writeOverhang(task, returned.previous, null), copied);
  if (keeper === null) return outcome(true, copied);
  if (fits(keeper)) {
    // A design made for an extended bin starts with the margin. Any other one had it by hand.
    const noted =
      lent !== null ||
      noteLentMargin(design.id, {
        written: keeper,
        previous: before.length === 0 ? NO_OVERHANG : own,
      });
    return outcome(noted, copied);
  }
  return outcome(await writeOverhang(task, keeper, { written: keeper, previous }), copied);
}

/**
 * Brings the designs up to the drawer margin that their bins want in the open layout, so a design
 * prints the same from the bin designer as from the layout. A design that other bins, another
 * layout or a variant also uses stays as it is, and the bins here that differ link to a copy.
 */
export async function followMargin(
  before: MarginWants,
  wanted: MarginWants,
  layoutId: LayoutId,
  nameCopy: (name: string) => string
): Promise<MarginOutcome> {
  const copied: string[] = [];
  const waiting: DesignId[] = [];
  for (const id of movedDesigns(before, wanted)) {
    const loaded = await loadDesign(id);
    if (isErr(loaded)) continue;
    const { params } = loaded.value;
    if (params === undefined) continue;
    const task = {
      design: { ...loaded.value, params },
      wants: wanted.get(id) ?? [],
      layoutId,
      nameCopy,
    };
    if (!stillWanted(task)) {
      waiting.push(id);
      continue;
    }
    const followed = await followDesign(task, before.get(id) ?? []);
    if (followed.copied) copied.push(loaded.value.name);
    if (followed.waiting) waiting.push(id);
  }
  return { copied, waiting };
}
