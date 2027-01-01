/**
 * Shared by the cache-key sweeps: how to move each param to another valid
 * value, and how to tell that a warm cache served the wrong geometry.
 */
import { IMPLICATION_RULES } from '@/shared/constraints';
import type { BinParams } from '@/shared/types/bin';
import type { MeshData } from '../../../bridge/types';
import { getGenerateBin } from '../__kernel-tests__/wasmInit';
import { boundingBox, meshVolume } from '../__kernel-tests__/meshAssertions';
import { clearAllCaches } from '../shapeCache';

// ─── Perturbations ───────────────────────────────────────────────────────────

/**
 * How to move each parameter to a different, still-valid value.
 *
 * Booleans, numbers and nulls are handled generically. Everything else needs
 * an entry, keyed by dotted path: a union member has no derivable alternative,
 * and guessing one fabricates a state the designer cannot produce.
 *
 * `false` means "this leaf cannot change generated geometry" — colours,
 * authoring-only bookkeeping — and skips it. A function receives the current
 * value, which is how arrays are moved without hard-coding a length.
 */
/** Union-typed numbers inside an array element, which an increment invalidates. */
const CONSTRAINED_ELEMENT_FIELDS = new Set(['rotation']);

/**
 * Move every dimension of an array's first element at once.
 *
 * `leafPaths` stops at arrays, so a path inside an element is never a candidate
 * of its own and a per-field perturbation would only ever move the one field
 * someone hard-coded. Moving all of them means a key that serializes a SUBSET
 * of an element's fields is still caught the moment the build reads one it left
 * out — at the cost of naming the array rather than the field.
 */
function bumpEveryNumber(list: unknown): unknown {
  const items = list as Array<Record<string, unknown>>;
  if (items.length === 0) return items;
  const first = items[0];
  const bumped: Record<string, unknown> = { ...first };
  for (const [key, value] of Object.entries(first)) {
    if (typeof value === 'number' && !CONSTRAINED_ELEMENT_FIELDS.has(key)) bumped[key] = value + 2;
  }
  return [bumped, ...items.slice(1)];
}

const PERTURBATIONS: Record<string, unknown> = {
  // Merging the last cell into the first group is the smallest edit that
  // repartitions the grid; a group-id permutation would normalize straight
  // back to the same layout and test nothing.
  'compartments.cells': (cells: unknown) => {
    const list = cells as number[];
    if (list.length < 2) return list;
    return list.map((cell, i) => (i === list.length - 1 ? list[0] : cell));
  },
  // An override's ids name an adjacent pair, so only its angle may move.
  'compartments.dividerOverrides': (list: unknown) => {
    const overrides = list as Array<Record<string, unknown>>;
    if (overrides.length === 0) return [];
    const [first, ...rest] = overrides;
    return [{ ...first, offsetEnd: Number(first.offsetEnd ?? 0) + 3 }, ...rest];
  },
  inserts: bumpEveryNumber,
  cutouts: bumpEveryNumber,
  raisedShapes: bumpEveryNumber,
  fractionalEdgeX: 'start',
  fractionalEdgeY: 'start',
  style: 'slotted',
  'base.style': 'flat',
  'base.lightweightMode': 'underside',
  'base.footWallThickness': 1.5,
  'base.footLatticeX': 'half',
  'base.footLatticeY': 'half',
  'base.feet': 'detachable',
  'base.feetPinDiameter': 2.6,
  'scoop.radius': 6,
  'scoop.style': 'chamfer',
  'scoop.side': 'back',
  'lowFront.side': 'back',
  'lowFront.label.plates': 'cells',
  'label.support': 'none',
  'label.alignment': 'right',
  'label.edges': 'front',
  'label.mode': 'socket',
  'label.socketStyle': 'flush',
  'walls.shape': 'rectangle',
  'walls.front.alignment': 'left',
  'walls.back.alignment': 'left',
  'walls.left.alignment': 'left',
  'walls.right.alignment': 'left',
  'walls.interior.alignment': 'left',
  'handles.shape': 'oval',
  'pullTab.wall': (wall: unknown) => (wall === 'width' ? 'depth' : 'width'),
  'pullTab.walls': (walls: unknown) =>
    Array.isArray(walls) && walls.length > 1 ? (walls as unknown[]).slice(1) : ['back', 'left'],
  'pullTab.widthMode': (mode: unknown) => (mode === 'mm' ? 'percent' : 'mm'),
  'pullTab.centerAxis': (axis: unknown) => (axis === 'depth' ? 'width' : 'depth'),
  'slotConfig.crossStyle': 'notch',
  'slotConfig.longAxis': 'x',
  'slotConfig.partialStyle': 'partial',
  'slotConfig.layout': 'edge',
  'dividerPieces.height': 12,
  'cutoutConfig.fillReference': 'floor',
  'compartments.dividerHeight': 12,
  'compartments.floorRaises': [6],
  'compartments.labelTabsOff': [true],
  'wallPattern.pattern': 'grid',
  'floorPattern.pattern': 'grid',
  'floorTexture.pattern': 'ribs',
  'wallTexture.pattern': 'ribs',
  'lid.texture.pattern': 'ribs',
  'lid.attachment': 'magnets',
  'lid.grip.mode': 'dip',
  'slide.railMount': 'exterior',
  'surfaceText.wallAlign': 'top',
  'surfaceText.walls.front': 'WORLD',
  'surfaceText.walls.back': 'WORLD',
  'surfaceText.walls.left': 'WORLD',
  'surfaceText.walls.right': 'WORLD',
  'surfaceText.lidText': 'WORLD',
  'surfaceText.floorText': 'WORLD',
  'textDefaults.font': 'jetbrains-mono',
  'textDefaults.mode': 'emboss',
  'textDefaults.anchor': 'top-right',
  'textDefaults.sizeMode': 'fit',
  'textDefaults.textCase': 'none',
  'textDefaults.cutProfile': 'straight',
  'knifeRest.style': 'scallop',
  'knifeRest.color': false,
  'featureColors.body': false,
  'featureColors.lip': false,
  'featureColors.labelTab': false,
  'featureColors.base': false,
  'featureColors.scoop': false,
  'featureColors.dividers': false,
  'featureColors.text': false,
  'featureColors.lid': false,
  'featureColors.lidLip': false,
  'featureColors.topAccent.color': false,
  'featureColors.bottomAccent.color': false,
  'compartments.compartmentColors': false,
  'compartments.compartmentColorScopes': false,
  'compartments.stash': false,
  'compartments.drawnUnitCells': false,
  magnetAnchor: 'center',
  'base.lipTip': 'chamfer',
  'overhang.taper.profile': 'fillet',
  connectorStyle: 'snapClip',
  'edges.left': 'join',
  'edges.right': 'join',
  'edges.front': 'join',
  'edges.back': 'join',
  'screwHoles.headStyle': 'counterbore',
  'screwHoles.cellCorner': 'inner',
};

type Perturbation = { readonly kind: 'value'; readonly next: unknown } | { readonly kind: 'skip' };

export function perturbationFor(path: string, current: unknown): Perturbation | null {
  const declared = PERTURBATIONS[path];
  if (declared === false) return { kind: 'skip' };
  if (typeof declared === 'function')
    return { kind: 'value', next: (declared as (v: unknown) => unknown)(current) };
  if (declared !== undefined) return { kind: 'value', next: declared };
  // `null` on an override field means "inherit the shared value"; a concrete
  // number is what makes the feature diverge from it.
  if (current === null) return { kind: 'value', next: 8 };
  if (typeof current === 'boolean') return { kind: 'value', next: !current };
  if (typeof current === 'number') {
    if (Number.isInteger(current) && Math.abs(current) < 12)
      return { kind: 'value', next: current + 1 };
    if (current > 0 && current <= 1) return { kind: 'value', next: current * 0.5 };
    return { kind: 'value', next: current + Math.max(0.3, Math.abs(current) * 0.15) };
  }
  return null;
}

// ─── Params traversal ────────────────────────────────────────────────────────

export function leafPaths(value: unknown, prefix = ''): string[] {
  if (value === undefined) return [];
  if (value === null || typeof value !== 'object') return prefix ? [prefix] : [];
  if (Array.isArray(value)) return prefix ? [prefix] : [];
  return Object.entries(value as Record<string, unknown>).flatMap(([k, v]) =>
    leafPaths(v, prefix ? `${prefix}.${k}` : k)
  );
}

export function getAt(source: unknown, path: string): unknown {
  return path
    .split('.')
    .reduce<unknown>((acc, key) => (acc as Record<string, unknown> | undefined)?.[key], source);
}

export function setAt(source: unknown, path: string, value: unknown): unknown {
  const [head, ...rest] = path.split('.');
  const record = (source ?? {}) as Record<string, unknown>;
  const copy: Record<string, unknown> = { ...record };
  copy[head] = rest.length === 0 ? value : setAt(record[head], rest.join('.'), value);
  return copy;
}

function deepMerge(base: unknown, patch: unknown): unknown {
  if (patch === null || typeof patch !== 'object' || Array.isArray(patch)) return patch;
  const out: Record<string, unknown> = { ...(base as Record<string, unknown> | undefined) };
  for (const [k, v] of Object.entries(patch as Record<string, unknown>)) {
    out[k] = deepMerge((base as Record<string, unknown> | undefined)?.[k], v);
  }
  return out;
}

/**
 * Settle params onto the implication rules' fixpoint.
 *
 * Moving one half of a coupled pair fabricates a state the designer never
 * emits — `style: 'solid'` without `base.solid` is the one that bites, because
 * `shellKey` tracks the base flag and would look defective for ignoring the
 * other. Settling first means the sweep only ever asserts over reachable bins.
 */
export function settle(params: BinParams): BinParams {
  let settled = params;
  for (let i = 0; i < 10; i++) {
    let changed = false;
    for (const rule of IMPLICATION_RULES) {
      if (!rule.when(settled)) continue;
      settled = deepMerge(settled, rule.apply(settled)) as BinParams;
      changed = true;
    }
    if (!changed) break;
  }
  return settled;
}

// ─── Recording proxy ─────────────────────────────────────────────────────────

/**
 * Deep read-recording proxy: collects every property path the callee touches.
 * `absent` collects those that had no value, which `leafPaths` cannot list.
 */
export function recordingProxy<T extends object>(
  target: T,
  sink: Set<string>,
  prefix = '',
  absent?: Set<string>
): T {
  return new Proxy(target, {
    get(obj, prop, receiver): unknown {
      if (typeof prop === 'symbol') return Reflect.get(obj, prop, receiver);
      const value: unknown = Reflect.get(obj, prop, receiver);
      // An array index read is a read of the array; per-index paths would
      // explode the candidate set without naming a different input.
      const isIndex = Array.isArray(obj) && /^\d+$/.test(prop);
      const path = isIndex ? prefix : prefix ? `${prefix}.${prop}` : prop;
      if (!isIndex) sink.add(path);
      if (!isIndex && value === undefined) absent?.add(path);
      return value !== null && typeof value === 'object'
        ? recordingProxy(value, sink, path, absent)
        : value;
    },
  });
}

// ─── Warm against cold ───────────────────────────────────────────────────────

export function binVolume(params: BinParams): number {
  return meshVolume(getGenerateBin()(params));
}

/**
 * Whether generating `b` with caches warmed by `a` differs from generating `b`
 * cold — the only statement of the defect a user would ever see.
 */
export function servesStaleBin(a: BinParams, b: BinParams): boolean {
  clearAllCaches();
  const cold = binVolume(b);
  clearAllCaches();
  binVolume(a);
  const warm = binVolume(b);
  clearAllCaches();
  return Math.abs(warm - cold) > 1e-6;
}

/**
 * What a mesh shows of its solid. Mean and mean square of the vertices per axis
 * are there for features that only change place: a half foot moved to the other
 * end, or four magnets moved in from the corners, keeps the other three.
 */
interface MeshMeasure {
  readonly triangles: number;
  readonly volume: number;
  readonly bounds: readonly number[];
  readonly spread: readonly number[];
}

function measure(result: MeshData): MeshMeasure {
  const { vertices } = result;
  const spread = [0, 0, 0, 0, 0, 0];
  for (let i = 0; i < vertices.length; i++) {
    spread[i % 3] += vertices[i];
    spread[(i % 3) + 3] += vertices[i] ** 2;
  }
  return {
    triangles: result.triangleCount,
    volume: meshVolume(result),
    bounds: Object.values(boundingBox(vertices)),
    spread: spread.map((total) => (total * 3) / vertices.length),
  };
}

function sameMesh(a: MeshMeasure, b: MeshMeasure): boolean {
  const near = (x: readonly number[], y: readonly number[], slack: number): boolean =>
    x.every((value, i) => Math.abs(value - y[i]) <= slack);
  return (
    a.triangles === b.triangles &&
    Math.abs(a.volume - b.volume) <= 1e-6 * Math.max(1, b.volume) &&
    near(a.bounds, b.bounds, 1e-4) &&
    near(a.spread, b.spread, 1e-3)
  );
}

/** One param moved to another valid value. */
export interface ParamEdit {
  readonly path: string;
  readonly next: unknown;
}

/** An edit for each path; `undeclared` names the leaves that need an entry in `PERTURBATIONS`. */
export function leafEdits(
  base: unknown,
  paths: readonly string[]
): { readonly edits: ParamEdit[]; readonly undeclared: string[] } {
  const edits: ParamEdit[] = [];
  const undeclared: string[] = [];
  for (const path of paths) {
    const current = getAt(base, path);
    const perturbation = perturbationFor(path, current);
    if (!perturbation) undeclared.push(`${path} (currently ${JSON.stringify(current)})`);
    else if (perturbation.kind === 'value') edits.push({ path, next: perturbation.next });
  }
  return { edits, undeclared };
}

interface CacheSubject<T> {
  readonly base: T;
  readonly edits: readonly ParamEdit[];
  readonly settle?: (params: T) => T;
  readonly build: (params: T) => MeshData;
  readonly clearCaches: () => void;
}

/** Fewer than any of the LRU caches holds, so no edit evicts the entries of `base`. */
const EDITS_PER_WARM_UP = 4;

/**
 * Builds each edit of `base` cold, then again on caches warmed by `base`.
 * `stale` lists the edits that came back different. `moved` lists the paths
 * whose cold build differs from `base`: the sweep is blind to all the others.
 * An edit that settles back onto `base` is not built.
 */
export function sweepWarmAgainstCold<T>({
  base,
  edits,
  settle: settleParams = (params: T): T => params,
  build,
  clearCaches,
}: CacheSubject<T>): { readonly stale: string[]; readonly moved: string[] } {
  clearCaches();
  const unedited = measure(build(base));
  const settledBase = JSON.stringify(settleParams(base));

  const movers = edits.flatMap(({ path, next }) => {
    const params = settleParams(setAt(base, path, next) as T);
    if (JSON.stringify(params) === settledBase) return [];
    clearCaches();
    const cold = measure(build(params));
    return sameMesh(cold, unedited) ? [] : [{ path, next, params, cold }];
  });

  const stale: string[] = [];
  movers.forEach(({ path, next, params, cold }, i) => {
    if (i % EDITS_PER_WARM_UP === 0) {
      clearCaches();
      build(base);
    }
    if (sameMesh(measure(build(params)), cold)) return;
    stale.push(`${path}: ${JSON.stringify(getAt(base, path))} -> ${JSON.stringify(next)}`);
  });
  clearCaches();
  return { stale, moved: movers.map(({ path }) => path) };
}
