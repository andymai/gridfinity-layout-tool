import { CUTOUT_READER_LIMITS, POCKET_SHAPES } from '@/agent/contract/cutoutReader';
import type { PocketSummary, ReadMyCutoutsData } from '@/agent/contract/cutoutReader';
import { DESIGN_READER_LIMITS } from '@/agent/contract/designReader';
import type { BinParams, Cutout } from '@/shared/types/bin';
import { resolveCutoutLeanDeg } from '@/shared/types/bin';
import { expandCutoutArray } from '@/shared/utils/cutoutArray';
import {
  cutToolDepth,
  hasCutSize,
  planCutoutCuts,
  subtractFront,
  unitCopies,
} from '@/shared/utils/cutoutCutPlan';
import type { CutoutCutUnit } from '@/shared/utils/cutoutCutPlan';
import { cutoutDepthFrame, cutoutDepthMode } from '@/shared/utils/cutoutDepth';
import { clearedProfile } from '@/shared/utils/cutoutFit';
import { effectiveOpenSides } from '@/shared/utils/cutoutOpenSides';
import { shallowerDepth } from '@/shared/utils/cutoutSplit';
import type { OpenDesign } from './designs';

type Raw = Record<string, unknown>;

const finite = (value: unknown): number =>
  typeof value === 'number' && Number.isFinite(value) ? value : 0;

// Stored values reach the model, so each is bounded to what the read's schema takes.
const bounded = (value: unknown, min: number, max: number): number =>
  Math.round(Math.min(max, Math.max(min, finite(value))) * 100) / 100;

// The worker turns by any angle, so a stored 450 turns as 90 does.
const turn = (value: unknown): number => bounded(((finite(value) % 360) + 360) % 360, 0, 360);

const isShape = (value: unknown): value is PocketSummary['shape'] =>
  (POCKET_SHAPES as readonly unknown[]).includes(value);

const isCutout = (raw: unknown): raw is Cutout =>
  raw !== null &&
  typeof raw === 'object' &&
  typeof (raw as Raw).id === 'string' &&
  isShape((raw as Raw).shape);

interface Facts {
  readonly id: string;
  readonly repeat: PocketSummary['repeat'];
  readonly through: boolean;
  readonly groupOp: PocketSummary['groupOp'];
  readonly front: boolean;
  readonly openSides: PocketSummary['openSides'];
  /** The fill above the floor; null when the app cannot plan the cuts, so the stored values stand. */
  readonly fill: number | null;
}

// The generator's own gates: a hidden cutout is absent, a caption cuts no
// cavity, a BREP tool needs a fill surface and a size, and a mesh needs depth.
function uncutOf(copy: Cutout, fill: number | null): PocketSummary['uncut'] {
  if (copy.hidden === true) return 'hidden';
  if (copy.shape === 'text') return 'caption';
  if (fill === null) return null;
  if (copy.shape === 'mesh') return finite(copy.cutDepth) > 0 ? null : 'noSize';
  if (fill <= 0) return 'noFill';
  return hasCutSize(copy) ? null : 'noSize';
}

function depthsOf(copy: Cutout, facts: Facts): { deep: number; shallow: number } {
  const { fill } = facts;
  if (fill === null || copy.shape === 'mesh')
    return { deep: copy.cutDepth, shallow: copy.cutDepth };
  if (facts.through) return { deep: fill, shallow: fill };
  return { deep: cutToolDepth(copy, fill), shallow: Math.min(shallowerDepth(copy), fill) };
}

function pocketOf(copy: Cutout, facts: Facts): PocketSummary {
  const { deep, shallow } = depthsOf(copy, facts);
  const mode = cutoutDepthMode(copy);
  return {
    id: facts.id.slice(0, 64),
    shape: copy.shape,
    x: bounded(copy.x, -10_000, 10_000),
    y: bounded(copy.y, -10_000, 10_000),
    width: bounded(copy.width, 0, 10_000),
    depth: bounded(copy.depth, 0, 10_000),
    rotation: turn(copy.rotation),
    cutDepth: bounded(deep, 0, 10_000),
    splitDepth: shallow < deep ? bounded(shallow, 0, 10_000) : null,
    depthMode: facts.through ? 'through' : mode === 'floor' ? 'floor' : 'fixed',
    clearance: bounded(clearedProfile(copy).clearance, 0, 10_000),
    leanDeg: bounded(resolveCutoutLeanDeg(copy), -90, 90),
    openSides: facts.openSides,
    label: typeof copy.label === 'string' ? copy.label.slice(0, CUTOUT_READER_LIMITS.LABEL) : '',
    group: typeof copy.groupId === 'string' ? copy.groupId.slice(0, 64) : null,
    uncut: uncutOf(copy, facts.fill),
    repeat: facts.repeat,
    groupOp: facts.groupOp,
    front: facts.front,
  };
}

const repeatOf = (index: number, of: number): PocketSummary['repeat'] =>
  of > 1 ? { index: index + 1, of } : null;

const sidesOf = (cutout: Cutout, params: BinParams): PocketSummary['openSides'] =>
  effectiveOpenSides(cutout, params).map((s) => ({ side: s.side, tunnel: s.tunnel === true }));

/** A unit of the generator's own cut plan, copy by copy, each copy under its stored id. */
function unitPockets(unit: CutoutCutUnit, params: BinParams, fill: number): PocketSummary[] {
  const copies = unitCopies(unit);
  if (unit.kind === 'single') {
    const openSides = sidesOf(unit.cutout, params);
    return copies.map(([copy], i) =>
      pocketOf(copy, {
        id: unit.cutout.id,
        repeat: repeatOf(i, copies.length),
        through: unit.through,
        groupOp: null,
        front: false,
        openSides,
        fill,
      })
    );
  }
  const front = subtractFront(unit);
  const openSides = unit.members.map((member) => sidesOf(member, params));
  return copies.flatMap((copy, i) =>
    copy.map((placed, j) =>
      pocketOf(placed, {
        id: unit.members[j].id,
        repeat: repeatOf(i, copies.length),
        through: false,
        groupOp: unit.op,
        front: unit.members[j] === front,
        openSides: openSides[j],
        fill,
      })
    )
  );
}

const stored = (cutout: Cutout, fill: number | null): Facts => ({
  id: cutout.id,
  repeat: null,
  through: false,
  groupOp: null,
  front: false,
  openSides: [],
  fill,
});

/**
 * The pockets in list order, each group at its first member that cuts. The
 * cut ones come from the generator's plan; a hidden cutout and a caption list
 * as stored, and a mesh imprint repeats as the mesh stage cuts it, alone.
 */
function pocketsOf(params: BinParams, cutouts: readonly Cutout[], fill: number): PocketSummary[] {
  const units = new Map<Cutout, CutoutCutUnit>();
  for (const unit of planCutoutCuts(cutouts, params, { through: true })) {
    units.set(unit.kind === 'single' ? unit.cutout : unit.members[0], unit);
  }
  return cutouts.flatMap((cutout) => {
    const unit = units.get(cutout);
    if (unit) return unitPockets(unit, params, fill);
    if (cutout.hidden === true || cutout.shape === 'text')
      return [pocketOf(cutout, stored(cutout, fill))];
    if (cutout.shape !== 'mesh') return [];
    const copies = expandCutoutArray(cutout);
    const openSides = sidesOf(cutout, params);
    return copies.map((copy, i) =>
      pocketOf(copy, { ...stored(cutout, fill), repeat: repeatOf(i, copies.length), openSides })
    );
  });
}

const listOf = (value: unknown): readonly unknown[] => (Array.isArray(value) ? value : []);

const count = (value: number): number => Math.min(value, 100_000);

const bytes = (value: unknown): number => new TextEncoder().encode(JSON.stringify(value)).length;

// Character limits cannot bound bytes: a CJK character takes three, so the
// last pockets go until the read fits, and the total still counts them all.
function withinBudget(data: ReadMyCutoutsData): ReadMyCutoutsData {
  let fitted = data;
  while (fitted.cutouts !== null && fitted.cutouts.pockets.length > 0) {
    if (bytes(fitted) <= DESIGN_READER_LIMITS.BYTES) break;
    fitted = {
      ...fitted,
      cutouts: { ...fitted.cutouts, pockets: fitted.cutouts.pockets.slice(0, -1) },
    };
  }
  return fitted;
}

/** The pockets on the floor of the design open in the bin designer, for read_my_cutouts. */
export function readCutouts(open: OpenDesign | null): ReadMyCutoutsData {
  if (open === null) return { cutouts: null, missing: 'notOpen' };
  if (open.params === undefined || open.board === undefined) {
    return { cutouts: null, missing: 'notBin' };
  }
  // The pockets of a bin that is not solid stay stored, but the print has none.
  if (!open.board.solid) return { cutouts: null, missing: 'notSolid' };
  const params = open.params as BinParams;
  const cutouts = listOf(params.cutouts).filter(isCutout);
  let pockets: PocketSummary[];
  let fillMm: number | null;
  try {
    fillMm = cutoutDepthFrame(params).fillDepthMm;
    pockets = pocketsOf(params, cutouts, fillMm);
  } catch {
    fillMm = null;
    pockets = cutouts.map((cutout) => pocketOf(cutout, stored(cutout, null)));
  }
  const lid = params.lid as unknown;
  const lidCutouts =
    lid !== null && typeof lid === 'object' ? listOf((lid as Raw).cutouts) : ([] as const);
  return withinBudget({
    cutouts: {
      design: open.name.slice(0, 64),
      floorMm: {
        width: bounded(open.board.width, 0, 10_000),
        depth: bounded(open.board.depth, 0, 10_000),
      },
      fillMm: fillMm === null ? null : bounded(fillMm, 0, 10_000),
      shapedFloor: open.board.shaped,
      total: count(pockets.length),
      pockets: pockets.slice(0, CUTOUT_READER_LIMITS.POCKETS),
      lidPockets: open.board.lid ? count(lidCutouts.length) : 0,
    },
    missing: null,
  });
}
