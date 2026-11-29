import { CUTOUT_READER_LIMITS, POCKET_SHAPES } from '@/agent/contract/cutoutReader';
import type { PocketSummary, ReadMyCutoutsData } from '@/agent/contract/cutoutReader';
import { DESIGN_READER_LIMITS } from '@/agent/contract/designReader';
import { expandCutoutArray } from '@/shared/utils/cutoutArray';

type Cutout = Parameters<typeof expandCutoutArray>[0];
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

function pocketOf(
  cutout: Raw,
  id: string,
  shape: PocketSummary['shape'],
  repeat: PocketSummary['repeat']
): PocketSummary {
  return {
    id: id.slice(0, 64),
    shape,
    x: bounded(cutout.x, -10_000, 10_000),
    y: bounded(cutout.y, -10_000, 10_000),
    width: bounded(cutout.width, 0, 10_000),
    depth: bounded(cutout.depth, 0, 10_000),
    rotation: bounded(cutout.rotation, -360, 360),
    cutDepth: bounded(cutout.cutDepth, 0, 10_000),
    depthMode:
      cutout.depthMode === 'floor' || cutout.depthMode === 'through' ? cutout.depthMode : 'fixed',
    label:
      typeof cutout.label === 'string' ? cutout.label.slice(0, CUTOUT_READER_LIMITS.LABEL) : '',
    group: typeof cutout.groupId === 'string' ? cutout.groupId.slice(0, 64) : null,
    hidden: cutout.hidden === true,
    repeat,
  };
}

/** A stored cutout as its pockets: one, or each copy of its repeat, which the app caps. */
function pocketsOf(raw: unknown): PocketSummary[] {
  if (raw === null || typeof raw !== 'object') return [];
  const cutout = raw as Raw;
  if (typeof cutout.id !== 'string' || !isShape(cutout.shape)) return [];
  const shape = cutout.shape;
  if (cutout.array === undefined || cutout.array === null)
    return [pocketOf(cutout, cutout.id, shape, null)];
  let copies: readonly Cutout[];
  try {
    copies = expandCutoutArray(cutout as unknown as Cutout);
  } catch {
    return [pocketOf(cutout, cutout.id, shape, null)];
  }
  const id = cutout.id;
  return copies.map((copy, i) =>
    pocketOf(copy as unknown as Raw, id, shape, { index: i + 1, of: copies.length })
  );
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
  const params = open.params as Raw;
  const pockets = listOf(params.cutouts).flatMap(pocketsOf);
  const lid = params.lid !== null && typeof params.lid === 'object' ? (params.lid as Raw) : {};
  return withinBudget({
    cutouts: {
      design: open.name.slice(0, 64),
      floorMm: {
        width: bounded(open.board.width, 0, 10_000),
        depth: bounded(open.board.depth, 0, 10_000),
      },
      shapedFloor: open.board.shaped,
      total: count(pockets.length),
      pockets: pockets.slice(0, CUTOUT_READER_LIMITS.POCKETS),
      lidPockets: lid.enabled === true ? count(listOf(lid.cutouts).length) : 0,
    },
    missing: null,
  });
}
