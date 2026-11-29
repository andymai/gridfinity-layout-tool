import { CUTOUT_READER_LIMITS, POCKET_SHAPES } from '@/agent/contract/cutoutReader';
import type { PocketSummary, ReadMyCutoutsData } from '@/agent/contract/cutoutReader';
import { DESIGN_READER_LIMITS } from '@/agent/contract/designReader';
import type { BinParams, Cutout } from '@/shared/types/bin';
import { expandCutoutArray } from '@/shared/utils/cutoutArray';
import {
  cutToolDepth,
  planCutoutCuts,
  subtractFront,
  unitCopies,
} from '@/shared/utils/cutoutCutPlan';
import type { CutoutCutUnit } from '@/shared/utils/cutoutCutPlan';
import { cutoutDepthFrame } from '@/shared/utils/cutoutDepth';
import { clearedProfile } from '@/shared/utils/cutoutFit';
import { shallowerDepth } from '@/shared/utils/cutoutSplit';
import type { OpenDesign } from './designs';

type Raw = Record<string, unknown>;

const round = (value: number): number => Math.round(value * 10) / 10;

// Stored values reach the model, so each is bounded to what the read's schema takes.
const bounded = (value: unknown, min: number, max: number): number =>
  typeof value === 'number' && Number.isFinite(value)
    ? round(Math.min(max, Math.max(min, value)))
    : 0;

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
  /** The fill above the floor, which no tool reaches past; null when the copy cuts no tool. */
  readonly fill: number | null;
}

function pocketOf(copy: Cutout, facts: Facts): PocketSummary {
  const { fill } = facts;
  const deep = fill === null ? copy.cutDepth : facts.through ? fill : cutToolDepth(copy, fill);
  const shallow = fill === null || facts.through ? deep : Math.min(shallowerDepth(copy), fill);
  return {
    id: facts.id.slice(0, 64),
    shape: copy.shape,
    x: bounded(copy.x, -10_000, 10_000),
    y: bounded(copy.y, -10_000, 10_000),
    width: bounded(copy.width, 0, 10_000),
    depth: bounded(copy.depth, 0, 10_000),
    rotation: bounded(copy.rotation, -360, 360),
    cutDepth: bounded(deep, 0, 10_000),
    splitDepth: shallow < deep ? bounded(shallow, 0, 10_000) : null,
    depthMode: facts.through ? 'through' : copy.depthMode === 'floor' ? 'floor' : 'fixed',
    clearance: bounded(clearedProfile(copy).clearance, 0, 10_000),
    label: typeof copy.label === 'string' ? copy.label.slice(0, CUTOUT_READER_LIMITS.LABEL) : '',
    group: typeof copy.groupId === 'string' ? copy.groupId.slice(0, 64) : null,
    hidden: copy.hidden === true,
    repeat: facts.repeat,
    groupOp: facts.groupOp,
    front: facts.front,
  };
}

const repeatOf = (index: number, of: number): PocketSummary['repeat'] =>
  of > 1 ? { index: index + 1, of } : null;

/** A unit of the generator's own cut plan, copy by copy, each copy under its stored id. */
function unitPockets(unit: CutoutCutUnit, fill: number): PocketSummary[] {
  const copies = unitCopies(unit);
  if (unit.kind === 'single') {
    return copies.map(([copy], i) =>
      pocketOf(copy, {
        id: unit.cutout.id,
        repeat: repeatOf(i, copies.length),
        through: unit.through,
        groupOp: null,
        front: false,
        fill,
      })
    );
  }
  const front = subtractFront(unit);
  return copies.flatMap((copy, i) =>
    copy.map((placed, j) =>
      pocketOf(placed, {
        id: unit.members[j].id,
        repeat: repeatOf(i, copies.length),
        through: false,
        groupOp: unit.op,
        front: unit.members[j] === front,
        fill,
      })
    )
  );
}

const loose = (cutout: Cutout): Facts => ({
  id: cutout.id,
  repeat: null,
  through: false,
  groupOp: null,
  front: false,
  fill: null,
});

/**
 * The pockets in list order, each group at its first member that cuts. The
 * cut ones come from the generator's plan; a hidden cutout and a caption list
 * as stored, and a mesh imprint repeats as the mesh stage cuts it, alone.
 */
function pocketsOf(params: BinParams, cutouts: readonly Cutout[]): PocketSummary[] {
  const fill = cutoutDepthFrame(params).fillDepthMm;
  const units = new Map<Cutout, CutoutCutUnit>();
  for (const unit of planCutoutCuts(cutouts, params, { through: true })) {
    units.set(unit.kind === 'single' ? unit.cutout : unit.members[0], unit);
  }
  return cutouts.flatMap((cutout) => {
    const unit = units.get(cutout);
    if (unit) return unitPockets(unit, fill);
    if (cutout.hidden === true || cutout.shape === 'text') return [pocketOf(cutout, loose(cutout))];
    if (cutout.shape !== 'mesh') return [];
    const copies = expandCutoutArray(cutout);
    return copies.map((copy, i) =>
      pocketOf(copy, { ...loose(cutout), repeat: repeatOf(i, copies.length), fill })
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
    pockets = pocketsOf(params, cutouts);
    fillMm = cutoutDepthFrame(params).fillDepthMm;
  } catch {
    // Settings that the generator cannot plan cut nothing that a read could
    // name, so the read lists the stored pockets as they are.
    pockets = cutouts.map((cutout) => pocketOf(cutout, loose(cutout)));
    fillMm = null;
  }
  const lid = params.lid as unknown;
  const lidOn = lid !== null && typeof lid === 'object' && (lid as Raw).enabled === true;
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
      lidPockets: lidOn ? count(listOf((lid as Raw).cutouts).length) : 0,
    },
    missing: null,
  });
}
