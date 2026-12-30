import { isErr } from '@/core/result';
import type { DesignId, LayoutId, OverhangConfig } from '@/core/types';
import {
  isEditedInDesigner,
  listDesigns,
  loadDesign,
  writeOverDesign,
} from '@/features/bin-designer';
import {
  forgetGoneDesigns,
  lentMargin,
  marginCopies,
  noteLentMargin,
} from '@/shared/utils/marginLedger';
import type { LentMargin } from '@/shared/utils/marginLedger';
import { sameJson, stableJson } from '@/shared/utils/stableJson';
import { movedDesigns, withoutStashed } from '../domain/marginWants';
import type { MarginWant, MarginWants } from '../domain/marginWants';
import { extendedInAnotherLayout, usedInAnotherLayout } from './designUsers';
import { moveToCopies } from './marginCopies';
import { asHeld, heldBy, stillWanted } from './marginTask';
import type { BinDesign, Library, MarginTask } from './marginTask';

const NO_OVERHANG: OverhangConfig = { left: 0, right: 0, front: 0, back: 0, feet: false };

export interface MarginOutcome {
  /** The names of the designs whose bins moved to a copy. */
  readonly copied: readonly string[];
  /** Designs that changed meanwhile, here or in the open editor, so they need another try. */
  readonly waiting: readonly DesignId[];
  readonly tooWide: boolean;
}

interface Followed {
  readonly copied: boolean;
  readonly waiting: boolean;
}

/** The overhang that the margin wrote into this design, while the design still has it. */
function lentTo(design: BinDesign, before: readonly MarginWant[]): LentMargin | null {
  const own = design.params.overhang;
  const noted = lentMargin(design.id);
  if (noted !== null && own !== undefined && sameJson(own, asHeld(design, noted.written))) {
    return { written: own, previous: noted.previous };
  }
  // A design made before these notes, or on another device, has none.
  const made = before.some((want) => want.overhang !== null && sameJson(own, want.overhang));
  return made && own !== undefined ? { written: own, previous: NO_OVERHANG } : null;
}

const holdsWideMargin = (design: BinDesign, wants: readonly MarginWant[]): boolean =>
  wants.length > 0 &&
  wants.every(
    ({ wideOverhang }) =>
      wideOverhang !== undefined && sameJson(design.params.overhang, asHeld(design, wideOverhang))
  );

const extendedOf = (wants: readonly MarginWant[]): OverhangConfig[] => [
  ...new Map(
    wants.flatMap(({ overhang }) =>
      overhang === null ? [] : [[stableJson(overhang), overhang] as const]
    )
  ).values(),
];

/** `moved`: the margins whose bins went to a copy just before. */
async function writeOverhang(
  task: MarginTask,
  overhang: OverhangConfig,
  lent: LentMargin | null,
  moved: readonly OverhangConfig[]
): Promise<boolean> {
  const { design } = task;
  if (!stillWanted(task, moved)) return false;
  const noted = lentMargin(design.id);
  // The note goes first: once the design changed, its old overhang is only in the note.
  if (lent !== null && !noteLentMargin(design.id, lent)) return false;
  const params = { ...design.params, overhang };
  const written = await writeOverDesign(design, params, () => stillWanted(task, moved));
  if (written !== 'written') {
    // A stuck write left the margin in the design, so its note stays.
    // Another tab can note its own margin meanwhile.
    const isOurs = lent !== null && sameJson(lentMargin(design.id), lent);
    if (isOurs && written === 'unwritten') noteLentMargin(design.id, noted);
    return false;
  }
  if (lent === null) noteLentMargin(design.id, null);
  (await task.library())?.set(design.id, { ...design, params });
  return true;
}

async function followDesign(task: MarginTask, before: readonly MarginWant[]): Promise<Followed> {
  const { design, wants, layoutId } = task;
  const own = design.params.overhang ?? NO_OVERHANG;
  const fits = (overhang: OverhangConfig): boolean => sameJson(overhang, own);
  const outcome = (written: boolean, copied = false): Followed => ({ copied, waiting: !written });
  const lent = lentTo(design, before);
  const previous = lent?.previous ?? own;
  // A margin that matched the design's own overhang replaced nothing.
  const owed = lent !== null && !fits(lent.previous) ? lent : null;
  const margins = extendedOf(wants);

  if (margins.length === 0 && owed === null) {
    // The person changed the overhang since, so the note must not claim it when it matches again.
    return outcome(lentMargin(design.id) === null || noteLentMargin(design.id, null));
  }
  // With no bin left here, a copy keeps its margin: the next extend looks for it.
  if (wants.length === 0 && marginCopies().get(design.id)?.plain === false) return outcome(true);

  const library = await task.library();
  if (library === null) return outcome(false);
  const hasVariants = [...library.values()].some((other) => other.variantOf === design.id);
  const alone = margins.length > 0 && wants.every((want) => want.overhang !== null);
  if (!alone && owed !== null) {
    // The next save of a variant's original would put the inherited margin back.
    const isTied = hasVariants || design.variantOf !== undefined;
    if (isTied || (await extendedInAnotherLayout(design.id, layoutId))) {
      if (wants.length === 0) return outcome(true);
      const away = [null, ...margins.filter((overhang) => !fits(overhang))];
      const copies = await moveToCopies(task, away, previous, library);
      return outcome(
        copies !== null,
        copies?.some((copy) => copy.isNew || copy.margin !== null)
      );
    }
    // The bins that need no margin must not print with the one that this design was lent.
    const copied = margins.length > 0;
    if (copied && (await moveToCopies(task, margins, previous, library)) === null) {
      return outcome(false);
    }
    return outcome(await writeOverhang(task, owed.previous, null, margins), copied);
  }

  const wanted = alone ? (margins.find(fits) ?? margins[0]) : null;
  const isShared = async (): Promise<boolean> =>
    task.inStash ||
    design.variantOf !== undefined ||
    hasVariants ||
    (await usedInAnotherLayout(design.id, layoutId));
  const keeper = wanted !== null && (fits(wanted) || !(await isShared())) ? wanted : null;
  const toCopy = margins.filter((overhang) => overhang !== keeper && !fits(overhang));
  const copied = toCopy.length > 0;
  if (copied && (await moveToCopies(task, toCopy, previous, library)) === null) {
    return outcome(false);
  }
  if (margins.some(fits)) {
    if (await isEditedInDesigner(design)) return outcome(false, copied);
    const noted = lent !== null || noteLentMargin(design.id, { written: own, previous: own });
    return outcome(noted, copied);
  }
  if (keeper === null) return outcome(true, copied);
  return outcome(await writeOverhang(task, keeper, { written: keeper, previous }, toCopy), copied);
}

async function readLibrary(): Promise<Library | null> {
  const listed = await listDesigns();
  if (isErr(listed)) return null;
  const library: Library = new Map(listed.value.map((design) => [design.id, design]));
  forgetGoneDesigns(new Set(library.keys()));
  return library;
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
  let tooWide = false;
  let read: Promise<Library | null> | undefined;
  const library = (): Promise<Library | null> => (read ??= readLibrary());
  for (const id of movedDesigns(before, wanted)) {
    const loaded = await loadDesign(id);
    if (isErr(loaded)) {
      if (loaded.error.code !== 'STORAGE_NOT_FOUND') waiting.push(id);
      continue;
    }
    const { params } = loaded.value;
    if (params === undefined) continue;
    const design = { ...loaded.value, params };
    const listed = wanted.get(id) ?? [];
    const wants = withoutStashed(listed);
    const task: MarginTask = {
      design,
      wants: heldBy(design, wants),
      inStash: listed.length > wants.length,
      layoutId,
      nameCopy,
      library,
    };
    if (!stillWanted(task)) {
      waiting.push(id);
      continue;
    }
    if (holdsWideMargin(design, wants)) continue;
    const earlier = before.get(id) ?? [];
    const followed = await followDesign(task, heldBy(design, earlier));
    if (followed.copied) copied.push(design.name);
    if (followed.waiting) waiting.push(id);
    else {
      const wasTold =
        earlier.some((want) => want.tooWide === true) && !holdsWideMargin(design, earlier);
      tooWide ||= !wasTold && wants.some((want) => want.tooWide);
    }
  }
  return { copied, waiting, tooWide };
}
