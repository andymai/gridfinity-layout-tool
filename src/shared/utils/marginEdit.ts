import { STAGING_ID } from '@/core/constants';
import type { Bin, DesignId } from '@/core/types';
import { err, ok } from '@/core/result';
import type { Result } from '@/core/result';
import { DESIGNER_CONSTRAINTS } from '@/shared/constants/bin';
import type { ItemKind } from '@/shared/types/item';
import { isShapedFootprint } from './binShape';
import {
  binCanExtendToMargin,
  binTouchesDrawerEdge,
  designKindExtendsToMargin,
  explicitBinOverhang,
  placedTaperWallMm,
} from './drawerMargin';
import type { OverhangLayout } from './drawerMargin';
import { draftAnglesFromFlare, draftFlareSides, maxDraftAngleDeg } from './wallDraft';

export type MarginTaper = NonNullable<Bin['marginTaper']>;

export const TAPER_STEP_MM = DESIGNER_CONSTRAINTS.TAPER_BAND_STEP;
export const MAX_FLARE_MM = DESIGNER_CONSTRAINTS.MAX_TAPER;

/** What the inspector offers for a placed bin's margin, or null when it offers nothing. */
export interface MarginControls {
  /** The bin abuts a padded drawer edge, so Extend into drawer margin shows. */
  readonly padded: boolean;
  /** False only for a bin whose design prints as stored, such as an imported mesh. */
  readonly extendable: boolean;
  /** A custom shape fills the margin with straight walls, so it takes no taper. */
  readonly shaped: boolean;
  readonly maxBand: number;
  /** The steepest lean that the build keeps, in degrees. */
  readonly leanLimit: number;
  readonly wallMm: number;
}

export function marginControls(
  bin: Bin,
  layout: OverhangLayout,
  designExtends: boolean
): MarginControls | null {
  const padded = binCanExtendToMargin(bin, layout.drawer, layout.baseplateParams);
  if (!padded && !binTouchesDrawerEdge(bin, layout.drawer)) return null;
  const linked = bin.linkedDesignId !== undefined;
  const extendable = !linked || designExtends;
  // A bin with no design gets no new taper on a bare edge, or each plain bin there would offer one.
  // One that it has still leans the wall, so its switch stays.
  const leans = bin.extendToMargin === true && bin.marginTaper?.enabled === true;
  if (!padded && !(extendable && (linked || leans))) return null;
  const wallMm = placedTaperWallMm(bin, layout);
  return {
    padded,
    extendable,
    shaped: isShapedFootprint(bin),
    maxBand: Math.min(
      DESIGNER_CONSTRAINTS.MAX_TAPER_BAND,
      Math.max(TAPER_STEP_MM, Math.round(bin.height * layout.heightUnitMm))
    ),
    leanLimit: Math.floor(maxDraftAngleDeg(wallMm) * 10) / 10,
    wallMm,
  };
}

/** The taper toggle shows for a bin that can extend, once its margin flag is on where padding is. */
export const canTaper = (controls: MarginControls, extendToMargin: boolean | undefined): boolean =>
  controls.extendable && !controls.shaped && (!controls.padded || extendToMargin === true);

export const taperOn = (bin: Bin, controls: MarginControls): boolean =>
  bin.marginTaper?.enabled === true && (controls.padded || bin.extendToMargin === true);

const sides = (n: number): { left: number; right: number; front: number; back: number } => ({
  left: n,
  right: n,
  front: n,
  back: n,
});

/**
 * The stored taper after a partial edit, as the inspector writes it: a new
 * taper starts as a chamfer a third of the wall high, and a change between a
 * draft and a flare keeps the rim where it is.
 */
export function mergeTaper(
  current: MarginTaper | undefined,
  partial: Partial<MarginTaper>,
  controls: MarginControls
): MarginTaper {
  const isDraft = current?.profile === 'draft';
  const prevBand = current?.bandHeight ?? 0;
  const turn: Partial<MarginTaper> =
    partial.profile === 'draft' && !isDraft && partial.angleDeg === undefined
      ? { angleDeg: draftAnglesFromFlare(sides(current?.flare ?? 0), controls.wallMm).left }
      : partial.profile !== undefined &&
          partial.profile !== 'draft' &&
          isDraft &&
          partial.flare === undefined
        ? { flare: draftFlareSides(sides(current.angleDeg ?? 0), controls.wallMm).left }
        : {};
  return {
    ...current,
    profile: current?.profile ?? 'chamfer',
    bandHeight: prevBand > 0 ? prevBand : Math.max(TAPER_STEP_MM, Math.round(controls.maxBand / 3)),
    enabled: current?.enabled ?? true,
    ...turn,
    ...partial,
  };
}

const onStep = (value: number, step: number): boolean =>
  Math.abs(value / step - Math.round(value / step)) < 1e-6;

function taperProblem(
  taper: MarginTaper,
  partial: Partial<MarginTaper>,
  controls: MarginControls
): string | null {
  const draft = taper.profile === 'draft';
  if (draft && (partial.bandHeight !== undefined || partial.flare !== undefined)) {
    return 'A draft taper takes angleDeg, the lean of the wall, and no bandHeight or flare.';
  }
  if (!draft && partial.angleDeg !== undefined) {
    return 'angleDeg sets a draft taper only: give profile draft with it, or set bandHeight and flare.';
  }
  const { bandHeight, flare, angleDeg } = partial;
  if (
    bandHeight !== undefined &&
    (bandHeight > controls.maxBand || !onStep(bandHeight, TAPER_STEP_MM))
  ) {
    return `bandHeight takes 0 to ${controls.maxBand} mm in steps of ${TAPER_STEP_MM} mm, up to the height of the bin.`;
  }
  if (flare !== undefined && (flare > MAX_FLARE_MM || !onStep(flare, TAPER_STEP_MM))) {
    return `flare takes 0 to ${MAX_FLARE_MM} mm in steps of ${TAPER_STEP_MM} mm.`;
  }
  if (
    angleDeg !== undefined &&
    (angleDeg > controls.leanLimit || !onStep(angleDeg, DESIGNER_CONSTRAINTS.DRAFT_ANGLE_STEP))
  ) {
    return `angleDeg takes 0 to ${controls.leanLimit} degrees on this bin, in steps of ${DESIGNER_CONSTRAINTS.DRAFT_ANGLE_STEP}: a steeper lean leaves too little wall.`;
  }
  return null;
}

export const SHAPED_BIN_TAPER =
  'A shaped bin, such as an L, takes no taper: only a rectangular bin does. extendToMargin alone can still fill the drawer margin.';

export const turnsTaperOff = (taper: Partial<MarginTaper>): boolean =>
  taper.enabled === false && Object.keys(taper).every((key) => key === 'enabled');

const STORED_SHAPE =
  'The bin links to an imported model or an assembly, which prints as stored, so it cannot extend.';
const NO_PADDING =
  'The baseplate has no padding on the drawer edges that this bin touches, so there is no margin to fill.';

/** Why a bin at a drawer edge has no margin controls. */
const edgeProblem = (bin: Bin): string =>
  bin.linkedDesignId === undefined
    ? `${NO_PADDING} A taper there needs a bin that links to a saved bin design: link one first with set.design.`
    : STORED_SHAPE;

export interface MarginEdit {
  readonly extendToMargin?: boolean;
  readonly taper?: Partial<MarginTaper>;
}

/**
 * The bin fields that an edit of Extend into drawer margin and its taper
 * writes, by the inspector's rules, or the reason that the inspector would not
 * take it. A taper on an edge with no padding carries the margin flag with it.
 */
export function marginPatch(
  bin: Bin,
  layout: OverhangLayout,
  designExtends: boolean,
  edit: MarginEdit
): Result<Partial<Pick<Bin, 'extendToMargin' | 'marginTaper'>>, string> {
  if (isShapedFootprint(bin) && edit.taper !== undefined && !turnsTaperOff(edit.taper)) {
    return err(SHAPED_BIN_TAPER);
  }
  const turnsOff =
    edit.extendToMargin !== true && (edit.taper === undefined || turnsTaperOff(edit.taper));
  // The export builds a rest from its knife block, never from the rest's own fields.
  if (bin.pairRole === 'rest' && !turnsOff) {
    return err(
      'A handle rest prints with its knife block, so it takes no drawer margin of its own. Set the margin on the knife block.'
    );
  }
  // The export builds an expanded footprint in place of the margin.
  if (explicitBinOverhang(bin) !== null && !turnsOff) {
    return err(
      'The bin has an Expanded footprint from Expand to fit, which takes the place of the drawer margin. The reader can clear it with Reset under Expanded footprint in the bin inspector.'
    );
  }
  const controls = marginControls(bin, layout, designExtends);
  if (controls === null) {
    return err(
      binTouchesDrawerEdge(bin, layout.drawer)
        ? edgeProblem(bin)
        : 'This bin is not against a drawer edge with a margin that it can grow into. A bin extends only on the edges of the drawer that it touches.'
    );
  }
  const patch: Partial<Pick<Bin, 'extendToMargin' | 'marginTaper'>> = {};
  let flag = bin.extendToMargin;
  if (edit.extendToMargin !== undefined) {
    if (edit.extendToMargin && !controls.extendable) return err(STORED_SHAPE);
    if (edit.extendToMargin && !controls.padded) {
      return err(
        `${NO_PADDING} A taper (marginTaper with enabled true) can still lean the wall out over the edge.`
      );
    }
    flag = edit.extendToMargin;
    if (edit.extendToMargin !== (bin.extendToMargin === true)) {
      patch.extendToMargin = edit.extendToMargin;
    }
  }
  if (edit.taper !== undefined) {
    if (!turnsTaperOff(edit.taper) && !canTaper(controls, flag)) {
      return err(
        controls.extendable
          ? 'On a padded edge the taper needs extendToMargin true: set it in the same update.'
          : STORED_SHAPE
      );
    }
    const taper = mergeTaper(bin.marginTaper, edit.taper, controls);
    const problem = taperProblem(taper, edit.taper, controls);
    if (problem !== null) return err(problem);
    patch.marginTaper = taper;
    // A new taper starts on, but a dormant one stays off until an edit turns it on.
    const switched =
      edit.taper.enabled ?? (bin.marginTaper === undefined ? taper.enabled : undefined);
    if (!controls.padded && switched !== undefined) patch.extendToMargin = switched;
  }
  return ok(patch);
}

/**
 * Whether the export builds a margin for the bin, as far as the layout tells:
 * the kind of its design is the one thing that it cannot check.
 */
export function marginShows(bin: Bin, layout: OverhangLayout): boolean {
  if (bin.extendToMargin !== true || bin.pairRole === 'rest') return false;
  if (explicitBinOverhang(bin) !== null) return false;
  if (binCanExtendToMargin(bin, layout.drawer, layout.baseplateParams)) return true;
  if (isShapedFootprint(bin)) return false;
  const taper = bin.marginTaper?.enabled === true ? bin.marginTaper : undefined;
  const leans =
    taper !== undefined &&
    (taper.profile === 'draft' ? (taper.angleDeg ?? 0) > 0 : (taper.flare ?? 0) > 0);
  return leans && binTouchesDrawerEdge(bin, layout.drawer);
}

export function marginExtendableBins(
  bins: readonly Bin[],
  layout: OverhangLayout,
  kinds: ReadonlyMap<DesignId, ItemKind>
): Bin[] {
  return bins.filter(
    (bin) =>
      bin.layerId !== STAGING_ID &&
      bin.pairRole !== 'rest' &&
      explicitBinOverhang(bin) === null &&
      designKindExtendsToMargin(
        bin.linkedDesignId === undefined ? undefined : kinds.get(bin.linkedDesignId)
      ) &&
      binCanExtendToMargin(bin, layout.drawer, layout.baseplateParams)
  );
}
