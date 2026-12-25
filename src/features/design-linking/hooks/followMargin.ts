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
import { lentMargin, noteLentMargin } from '../domain/marginLedger';
import type { LentMargin } from '../domain/marginLedger';
import { marginWants, marginsKey, movedDesigns } from '../domain/marginWants';
import type { MarginWant, MarginWants } from '../domain/marginWants';

const logger = createLogger('followMargin');

const NO_OVERHANG: OverhangConfig = { left: 0, right: 0, front: 0, back: 0, feet: false };

export interface MarginOutcome {
  /** The names of the designs whose extended bins moved to a copy. */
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

async function usedInAnotherLayout(id: DesignId, layoutId: LayoutId): Promise<boolean> {
  for (const entry of useLibraryStore.getState().library.entries) {
    if (entry.id !== layoutId && (await linksOf(entry)).has(id)) return true;
  }
  return false;
}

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

/** The name for a copy of a design, which can be such a copy itself. */
function copyNameOf(name: string, nameCopy: (name: string) => string): string {
  const unnumbered = withoutNumber(name);
  return unnumbered.endsWith(nameCopy('')) ? unnumbered : nameCopy(name);
}

function freeName(name: string, taken: ReadonlySet<string>): string {
  if (!taken.has(name)) return name;
  let next = 2;
  while (taken.has(`${name} ${next}`)) next += 1;
  return `${name} ${next}`;
}

interface Copy {
  readonly overhang: OverhangConfig;
  readonly id: DesignId;
  readonly isNew: boolean;
}

/**
 * An earlier copy with these params that no bin here uses without the margin, or a new one. A
 * design that only happens to match is another project of the person, so its name must match too.
 */
async function copyFor(
  { design, layoutId, nameCopy }: Task,
  overhang: OverhangConfig,
  previous: OverhangConfig,
  library: readonly SavedDesign[],
  taken: Set<string>
): Promise<Copy | null> {
  const params: BinParams = { ...design.params, overhang };
  const copyName = copyNameOf(design.name, nameCopy);
  const match = library.find(
    (other) =>
      other.id !== design.id &&
      other.variantOf === undefined &&
      withoutNumber(other.name) === copyName &&
      sameJson(other.params, params) &&
      !(liveWants(layoutId, other.id) ?? []).some((want) => want.overhang === null)
  );
  if (match !== undefined) return { overhang, id: match.id, isNew: false };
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
  taken.add(name);
  registerDesign(saved.value);
  noteLentMargin(saved.value.id, { written: overhang, previous });
  return { overhang, id: saved.value.id, isNew: true };
}

async function dropCopies(copies: readonly Copy[]): Promise<void> {
  for (const { id, isNew } of copies) {
    if (!isNew) continue;
    noteLentMargin(id, null);
    if (isOk(await deleteDesign(id))) removeRegistryEntry(id);
  }
}

/** Links the bins that want each margin to its copy. False, with no copy kept: the bins changed. */
async function moveToCopies(
  task: Task,
  margins: readonly OverhangConfig[],
  previous: OverhangConfig,
  library: readonly SavedDesign[]
): Promise<boolean> {
  const taken = new Set(library.map((design) => design.name));
  const copies: Copy[] = [];
  for (const overhang of margins) {
    const copy = await copyFor(task, overhang, previous, library, taken);
    if (copy !== null) copies.push(copy);
  }
  if (copies.length < margins.length || !stillWanted(task)) {
    await dropCopies(copies);
    return false;
  }
  for (const { binId, overhang } of liveWants(task.layoutId, task.design.id) ?? []) {
    const copy = copies.find((made) => sameJson(made.overhang, overhang));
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
  return true;
}

async function writeOverhang(
  task: Task,
  overhang: OverhangConfig,
  lent: LentMargin | null
): Promise<boolean> {
  const { design, layoutId } = task;
  if (liveWants(layoutId, design.id) === null) return false;
  const written = await writeOverDesign(design, { ...design.params, overhang });
  if (written === null) return false;
  noteLentMargin(design.id, lent);
  return true;
}

/**
 * Whether a design with no bin left here still needs its margin. A copy is there for the edge, and
 * the next extend looks for it. Another layout that shares the design wants the same margin.
 */
const keepsMargin = async ({ design, layoutId, nameCopy }: Task): Promise<boolean> =>
  withoutNumber(design.name) === copyNameOf(design.name, nameCopy) ||
  (await usedInAnotherLayout(design.id, layoutId));

async function followDesign(task: Task, before: readonly MarginWant[]): Promise<Followed> {
  const { design, wants, layoutId } = task;
  const own = design.params.overhang ?? NO_OVERHANG;
  const lent = lentTo(design, before);
  const previous = lent?.previous ?? own;
  const margins = extendedOf(wants);
  const fits = (overhang: OverhangConfig): boolean => sameJson(overhang, own);
  const outcome = (written: boolean, copied = false): Followed => ({ copied, waiting: !written });

  if (margins.length === 0) {
    if (lent === null || (wants.length === 0 && (await keepsMargin(task)))) return outcome(true);
    return outcome(await writeOverhang(task, lent.previous, null));
  }

  const listed = await listDesigns();
  if (isErr(listed)) return outcome(false);
  const alone = wants.every((want) => want.overhang !== null);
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
  if (copied && !(await moveToCopies(task, toCopy, previous, listed.value))) return outcome(false);
  if (returned !== null) return outcome(await writeOverhang(task, returned.previous, null), copied);
  if (keeper === null) return outcome(true, copied);
  if (fits(keeper)) {
    // A design made for an extended bin starts with the margin. Any other one had it by hand.
    if (lent === null) {
      noteLentMargin(design.id, {
        written: keeper,
        previous: before.length === 0 ? NO_OVERHANG : own,
      });
    }
    return outcome(true, copied);
  }
  return outcome(await writeOverhang(task, keeper, { written: keeper, previous }), copied);
}

/**
 * Brings the designs up to the drawer margin that their bins want in the open layout, so a design
 * prints the same from the bin designer as from the layout. A design that other bins, another
 * layout or a variant also uses stays as it is, and the extended bins link to a copy.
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
