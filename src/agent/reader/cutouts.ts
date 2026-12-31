import { CUTOUT_READER_LIMITS, POCKET_SHAPES } from '@/agent/contract/cutoutReader';
import type { PocketSummary, ReadMyCutoutsData } from '@/agent/contract/cutoutReader';
import { DESIGN_READER_LIMITS } from '@/agent/contract/designReader';
import type { BinParams, Cutout, KnifeSpec } from '@/shared/types/bin';
import {
  DEFAULT_KNIFE_SPEC,
  DEFAULT_POLYGON_SIDES,
  isCradle,
  resolveCutoutLeanDeg,
} from '@/shared/types/bin';
import { binDimensions, cutoutInterior } from '@/shared/utils/binDimensions';
import { solidFillOffsetMm } from '@/shared/utils/cutoutFill';
import { visibleMeshImprintCutouts } from '@/shared/generation/meshAsset';
import { meshAssetOutlines } from '@/shared/generation/meshOutlines';
import { expandCutoutArray } from '@/shared/utils/cutoutArray';
import {
  cutToolDepth,
  hasCutSize,
  planCutoutCuts,
  subtractFront,
  unitCopies,
} from '@/shared/utils/cutoutCutPlan';
import type { CutoutCutUnit } from '@/shared/utils/cutoutCutPlan';
import {
  cutoutDepthFrame,
  cutoutDepthMode,
  cutterDepth,
  withSeatedPockets,
} from '@/shared/utils/cutoutDepth';
import { clearedProfile, cutoutEntryProfile, entryChamferWidth } from '@/shared/utils/cutoutFit';
import { openSideChannels } from '@/shared/utils/cutoutOpenSides';
import { resolveScoop } from '@/shared/utils/cutoutScoopHelpers';
import { shallowerDepth } from '@/shared/utils/cutoutSplit';
import { fingerBottom } from '@/shared/utils/fingerAccess';
import { isPartialMask } from '@/shared/utils/cellMask';
import { knifeExitSide } from '@/shared/utils/lipGapPlan';
import { resolveOverhang } from '@/shared/utils/overhang';
import {
  isCutoutSocketMode,
  planCutoutSocketsForParams,
} from '@/shared/utils/cutoutLabelSocketPlan';
import { resolveTrapezoidTaper, trapezoidMaxCornerRadius } from '@/shared/utils/cutoutTrapezoid';
import type { OpenDesign } from './designs';
import { readRaisedShapes } from './raisedShapes';

// The builder sizes the edge of a split pocket by its shallow side, and gives a cradle
// plain edges and square ends.
function optionsOf(
  c: Cutout,
  shallow: number
): Pick<
  PocketSummary,
  'cornerRadius' | 'chamferWidth' | 'entryProfile' | 'keepApart' | 'finger' | 'labelMode'
> {
  const radius = isCradle(c) ? 0 : bounded(cutRadius(c), 0, 10_000);
  const chamfer = bounded(entryChamferWidth({ ...c, cutDepth: shallow }), 0, 10_000);
  const finger = fingerBottom(c);
  return {
    ...(radius > 0 ? { cornerRadius: radius } : {}),
    ...(chamfer > 0 ? { chamferWidth: chamfer, entryProfile: cutoutEntryProfile(c) } : {}),
    ...(typeof c.keepApart === 'boolean' ? { keepApart: c.keepApart } : {}),
    ...(finger === null ? {} : { finger }),
    ...(isCutoutSocketMode(c) ? { labelMode: 'socket' as const } : {}),
  };
}

// The exit mirrors the gates of the builder's `buildKnifeBreachChannels` and
// its caller, which builds none under a tapered wall.
function knifeOf(c: Cutout, cuts: boolean, tapered: boolean): Pick<PocketSummary, 'knife'> {
  if (c.shape !== 'knifeSlot') return {};
  const spec: Partial<Record<keyof KnifeSpec, unknown>> = c.knife ?? DEFAULT_KNIFE_SPEC;
  const openEnd = spec.openEnd === 'start' || spec.openEnd === 'end' ? spec.openEnd : null;
  const rotation = finite(c.rotation);
  const exits = openEnd !== null && cuts && !tapered && c.groupId === null && rotation % 90 === 0;
  return {
    knife: {
      preset: typeof spec.presetId === 'string' ? spec.presetId.slice(0, 64) : null,
      bladeMm: bounded(spec.bladeLengthMm, 0, 10_000),
      heelMm: bounded(spec.heelHeightMm, 0, 10_000),
      spineMm: bounded(spec.spineThicknessMm, 0, 10_000),
      handleWidthMm: bounded(spec.handleWidthMm, 0, 10_000),
      handleHeightMm: bounded(spec.handleHeightMm, 0, 10_000),
      handleSide: openEnd ?? 'enclosed',
      exitWall: exits ? knifeExitSide(rotation, openEnd) : null,
    },
  };
}

function floorOf(c: Cutout, deep: number, facts: Facts): Pick<PocketSummary, 'cradle' | 'scoop'> {
  if (isCradle(c)) return { cradle: true };
  if (facts.through || c.shape === 'mesh' || c.shape === 'text') return {};
  const { w, d, edges } = resolveScoop(c, deep);
  // w rounds the left and right edges, d the front and back, each only where its flag is on.
  // An edge that two shapes of a group share rounds by their radii alone, so those keep theirs.
  const across = !facts.alone || edges.left || edges.right ? w : 0;
  const along = !facts.alone || edges.front || edges.back ? d : 0;
  const scoop = bounded(Math.max(across, along), 0, 10_000);
  return scoop > 0 ? { scoop } : {};
}

/** The corner radius that the builder cuts, which the size of the pocket holds. */
function cutRadius(c: Cutout): number {
  const radius = Number.isFinite(c.cornerRadius) ? Math.max(0, c.cornerRadius) : 0;
  if (c.shape === 'rectangle') return Math.min(radius, Math.min(c.width, c.depth) / 2);
  return c.shape === 'trapezoid' ? Math.min(radius, trapezoidMaxCornerRadius(c)) : 0;
}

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
  /** No other shape cuts with this one, so no floor edge has a second owner. */
  readonly alone: boolean;
  /** For a mesh imprint: the mesh stage has its model, so it cuts. */
  readonly modelled: boolean;
  /**
   * How far the mesh stage can cut below the fill top: down to the bed. It is
   * `binDimensions().floorZ`, the mirror of the worker's `baseOffsetZ`, plus the fill.
   */
  readonly meshTop: number;
  /** The fill above the floor; null when the app cannot plan the cuts, so the stored values stand. */
  readonly fill: number | null;
  readonly tapered: boolean;
}

// The generator's own gates: a hidden cutout is absent, a caption cuts no
// cavity, a BREP tool needs a fill surface and a size, and a mesh imprint
// needs its model (`visibleMeshImprintCutouts`) and a depth.
function uncutOf(copy: Cutout, facts: Facts): PocketSummary['uncut'] {
  const { fill } = facts;
  if (copy.hidden === true) return 'hidden';
  if (copy.shape === 'text') return 'caption';
  if (fill === null) return null;
  if (copy.shape === 'mesh') {
    if (!facts.modelled) return 'noModel';
    if (facts.meshTop <= 0) return 'noFill';
    return finite(copy.cutDepth) > 0 ? null : 'noSize';
  }
  if (fill <= 0) return 'noFill';
  return hasCutSize(copy) ? null : 'noSize';
}

function depthsOf(copy: Cutout, facts: Facts): { deep: number; shallow: number } {
  const { fill } = facts;
  if (fill === null) return { deep: copy.cutDepth, shallow: copy.cutDepth };
  if (copy.shape === 'mesh') {
    const deep = Math.min(Math.max(0, finite(copy.cutDepth)), Math.max(0, facts.meshTop));
    return { deep, shallow: deep };
  }
  if (facts.through) return { deep: fill, shallow: fill };
  return { deep: cutToolDepth(copy, fill), shallow: cutterDepth(copy, shallowerDepth(copy), fill) };
}

function pocketOf(copy: Cutout, facts: Facts): PocketSummary {
  const { deep, shallow } = depthsOf(copy, facts);
  const mode = cutoutDepthMode(copy);
  const uncut = uncutOf(copy, facts);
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
    // Left out at the defaults: each field costs bytes on every pocket of a long list.
    ...optionsOf(copy, shallow),
    ...floorOf(copy, deep, facts),
    ...knifeOf(copy, uncut === null && deep > 0, facts.tapered),
    leanDeg: bounded(resolveCutoutLeanDeg(copy), -90, 90),
    taper: copy.shape === 'trapezoid' ? resolveTrapezoidTaper(copy.taper) : null,
    ...(copy.shape === 'polygon'
      ? { sides: bounded(Math.round(copy.sides ?? DEFAULT_POLYGON_SIDES), 3, 12) }
      : {}),
    label: typeof copy.label === 'string' ? copy.label.slice(0, CUTOUT_READER_LIMITS.LABEL) : '',
    group: typeof copy.groupId === 'string' ? copy.groupId.slice(0, 64) : null,
    uncut,
    repeat: facts.repeat,
    groupOp: facts.groupOp,
    front: facts.front,
  };
}

const repeatOf = (index: number, of: number): PocketSummary['repeat'] =>
  of > 1 ? { index: index + 1, of } : null;

/** A unit of the generator's own cut plan, copy by copy, each copy under its stored id. */
function unitPockets(unit: CutoutCutUnit, fill: number, tapered: boolean): PocketSummary[] {
  const copies = unitCopies(unit);
  if (unit.kind === 'single') {
    return copies.map(([copy], i) =>
      pocketOf(copy, {
        id: unit.cutout.id,
        repeat: repeatOf(i, copies.length),
        through: unit.through,
        groupOp: null,
        front: false,
        alone: true,
        modelled: false,
        meshTop: 0,
        fill,
        tapered,
      })
    );
  }
  const front = subtractFront(unit);
  // With fewer than two shapes that cut, `combineGroupSolids` cuts the one shape whole.
  const alone = unit.members.filter(hasCutSize).length < 2;
  const groupOp = alone ? 'union' : unit.op;
  return copies.flatMap((copy, i) =>
    copy.map((placed, j) =>
      pocketOf(placed, {
        id: unit.members[j].id,
        repeat: repeatOf(i, copies.length),
        through: false,
        groupOp,
        front: unit.members[j] === front,
        alone,
        modelled: false,
        meshTop: 0,
        fill,
        tapered,
      })
    )
  );
}

const stored = (cutout: Cutout, fill: number | null, tapered: boolean): Facts => ({
  id: cutout.id,
  repeat: null,
  through: false,
  groupOp: null,
  front: false,
  alone: true,
  modelled: false,
  meshTop: 0,
  fill,
  tapered,
});

/**
 * The pockets in list order, each group at its first member that cuts. The
 * cut ones come from the generator's plan; a hidden cutout and a caption list
 * as stored, and a mesh imprint repeats as the mesh stage cuts it, alone.
 */
function pocketsOf(
  params: BinParams,
  cutouts: readonly Cutout[],
  fill: number,
  tapered: boolean
): PocketSummary[] {
  const dims = binDimensions(params);
  const meshTop = dims.floorZ + dims.wallHeight - solidFillOffsetMm(params);
  // The mesh stage skips an imprint whose model has no outlines, as a file not yet on this thread.
  const modelled = new Set(
    visibleMeshImprintCutouts({ cutouts: [...cutouts], meshAssets: params.meshAssets }).filter(
      (c) => meshAssetOutlines(params.meshAssets?.[c.meshId ?? '']) !== undefined
    )
  );
  const units = new Map<Cutout, CutoutCutUnit>();
  for (const unit of planCutoutCuts(cutouts, params, { through: true })) {
    units.set(unit.kind === 'single' ? unit.cutout : unit.members[0], unit);
  }
  return cutouts.flatMap((cutout) => {
    const unit = units.get(cutout);
    if (unit) return unitPockets(unit, fill, tapered);
    if (cutout.hidden === true || cutout.shape === 'text')
      return [pocketOf(cutout, stored(cutout, fill, tapered))];
    if (cutout.shape !== 'mesh') return [];
    const copies = expandCutoutArray(cutout);
    const facts = { ...stored(cutout, fill, tapered), modelled: modelled.has(cutout), meshTop };
    return copies.map((copy, i) =>
      pocketOf(copy, { ...facts, repeat: repeatOf(i, copies.length) })
    );
  });
}

/**
 * Each pocket in socket mode with what the worker's socket plan cuts for it: the reason when it
 * cuts no socket, and the text of a repeat's one shared plate.
 */
function withSockets(pockets: PocketSummary[], params: BinParams): PocketSummary[] {
  if (!pockets.some((p) => p.labelMode === 'socket')) return pockets;
  const { innerW, innerD } = cutoutInterior(params);
  const plan = planCutoutSocketsForParams(params, innerW, innerD, binDimensions(params).wallHeight);
  const skipped = new Map(plan.skipped.map((skip) => [skip.cutoutId, skip.reason]));
  const plates = new Map(plan.sockets.map((socket) => [socket.cutoutId, socket.text]));
  return pockets.map((p) => {
    if (p.labelMode !== 'socket') return p;
    const reason = skipped.get(p.id);
    if (reason !== undefined) return { ...p, socketSkipped: reason };
    const text = p.repeat === null ? undefined : plates.get(p.id);
    return text === undefined ? p : { ...p, plateText: text.slice(0, CUTOUT_READER_LIMITS.LABEL) };
  });
}

/**
 * Each pocket with the walls that the builder's own channel plan opens for it.
 * A channel names its pocket and not the copy, and a repeat can turn each copy,
 * so each channel goes to the copy whose middle it starts at.
 */
function withOpenSides(pockets: PocketSummary[], params: BinParams): PocketSummary[] {
  const opened = new Map<PocketSummary, NonNullable<PocketSummary['openSides']>>();
  for (const channel of openSideChannels(params)) {
    const across = (channel.lo + channel.hi) / 2;
    const alongX = channel.side === 'left' || channel.side === 'right';
    const at = alongX ? { x: channel.start, y: across } : { x: across, y: channel.start };
    let copy: PocketSummary | undefined;
    let least = Infinity;
    for (const p of pockets) {
      if (p.id !== channel.ownerId || p.uncut !== null) continue;
      const off = Math.hypot(p.x + p.width / 2 - at.x, p.y + p.depth / 2 - at.y);
      if (off < least) [copy, least] = [p, off];
    }
    if (copy === undefined) continue;
    const sides = opened.get(copy) ?? [];
    if (sides.some((s) => s.side === channel.side)) continue;
    opened.set(copy, [
      ...sides,
      {
        side: channel.side,
        widthMm: bounded(channel.hi - channel.lo, 0, 10_000),
        tunnel: channel.tunnel,
      },
    ]);
  }
  if (opened.size === 0) return pockets;
  return pockets.map((p) => {
    const openSides = opened.get(p);
    return openSides ? { ...p, openSides } : p;
  });
}

// The worker's own derivation of the taper. A stored mask too broken to read
// counts as tapered, so the read claims no wall exit it cannot vouch for.
function taperedWalls(params: BinParams): boolean {
  try {
    return (
      resolveOverhang(isPartialMask(params.cellMask) ? undefined : params.overhang).taper !== null
    );
  } catch {
    return true;
  }
}

const listOf = (value: unknown): readonly unknown[] => (Array.isArray(value) ? value : []);

const count = (value: number): number => Math.min(value, 100_000);

const bytes = (value: unknown): number => new TextEncoder().encode(JSON.stringify(value)).length;

// Character limits cannot bound bytes: a CJK character takes three, so the
// last pockets go until the read fits, and the total still counts them all.
function withinBudget(data: ReadMyCutoutsData): ReadMyCutoutsData {
  let fitted = data;
  while (bytes(fitted) > DESIGN_READER_LIMITS.BYTES) {
    const { raised, cutouts } = fitted;
    if (raised !== undefined && raised.shapes.length > 0) {
      fitted = { ...fitted, raised: { ...raised, shapes: raised.shapes.slice(0, -1) } };
    } else if (cutouts !== null && cutouts.pockets.length > 0) {
      fitted = { ...fitted, cutouts: { ...cutouts, pockets: cutouts.pockets.slice(0, -1) } };
    } else break;
  }
  return fitted;
}

/** `wanted` are the selected ids that the floor has. The copies of a repeat share one id. */
function selectedIn(
  listed: readonly PocketSummary[],
  wanted: ReadonlySet<string>
): Pick<ReadMyCutoutsData, 'selected' | 'moreSelected'> {
  if (wanted.size === 0) return {};
  const selected = [...new Set(listed.map(({ id }) => id))].filter((id) => wanted.has(id));
  const moreSelected = wanted.size - selected.length;
  return { selected, ...(moreSelected > 0 && { moreSelected }) };
}

/** The pockets on the floor of the design open in the bin designer, for read_my_cutouts. */
export function readCutouts(open: OpenDesign | null): ReadMyCutoutsData {
  if (open === null) return { cutouts: null, missing: 'notOpen' };
  if (open.params === undefined || open.board === undefined) {
    return { cutouts: null, missing: 'notBin' };
  }
  const params = open.params as BinParams;
  const { board } = open;
  const raised = readRaisedShapes(params, isCutout);
  const withRaised = raised === undefined ? {} : { raised };
  // The pockets of a bin that is not solid stay stored, but the print has none.
  if (!open.board.solid) return withinBudget({ cutouts: null, missing: 'notSolid', ...withRaised });
  const cutouts = listOf(params.cutouts).filter(isCutout);
  let pockets: PocketSummary[];
  let fillMm: number | null;
  const tapered = taperedWalls(params);
  try {
    fillMm = cutoutDepthFrame(params).fillDepthMm;
    const built = withSeatedPockets({ ...params, cutouts }).cutouts;
    pockets = withSockets(withOpenSides(pocketsOf(params, built, fillMm, tapered), params), params);
  } catch {
    fillMm = null;
    pockets = cutouts.map((cutout) => pocketOf(cutout, stored(cutout, null, tapered)));
  }
  const ids = new Set(pockets.map(({ id }) => id));
  const selected = new Set(
    open.selectedPockets?.map((id) => id.slice(0, 64)).filter((id) => ids.has(id))
  );
  const listWith = (listed: readonly PocketSummary[]): ReadMyCutoutsData => ({
    cutouts: {
      design: open.name.slice(0, 64),
      floorMm: {
        width: bounded(board.width, 0, 10_000),
        depth: bounded(board.depth, 0, 10_000),
      },
      fillMm: fillMm === null ? null : bounded(fillMm, 0, 10_000),
      shapedFloor: board.shaped,
      total: count(pockets.length),
      pockets: listed.slice(0, CUTOUT_READER_LIMITS.POCKETS),
    },
    missing: null,
    ...(open.pocketScreen === undefined ? {} : { screen: open.pocketScreen }),
    ...selectedIn(listed.slice(0, CUTOUT_READER_LIMITS.POCKETS), selected),
    ...withRaised,
  });
  const whole = withinBudget(listWith(pockets));
  if (selected.size === 0 || whole.cutouts?.pockets.length === pockets.length) return whole;
  const [first, rest] = [true, false].map((is) =>
    pockets.filter(({ id }) => selected.has(id) === is)
  );
  const fitted = withinBudget(listWith([...first, ...rest]));
  // The budget can take pockets away again.
  return { ...fitted, ...selectedIn(fitted.cutouts?.pockets ?? [], selected) };
}
