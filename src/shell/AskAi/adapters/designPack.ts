import { CUTOUT_CHANGE_LIMITS } from '@/agent/contract';
import type {
  PackOption,
  PackedSize,
  ProposeDesignChangesInput,
  RoomChange,
} from '@/agent/contract';
import { addedIssue, issueWhat } from '@/agent/reader/cutoutArrange';
import type { PlaceIssue } from '@/agent/reader/cutoutArrange';
import { prepareDesignChanges } from '@/agent/changes/designChanges';
import type { DesignRules, PreparedDesign } from '@/agent/changes/designChanges';
import type { Settings } from './designCallShared';
import { layPocketsOut, pocketRulesOf, preparePocketsOn } from './designPockets';
import type { Cutout } from '@/shared/types/bin';
import { expandCutoutArray } from '@/shared/utils/cutoutArray';
import type { PreparedPockets } from './designPockets';

type PocketPreview = Extract<PreparedPockets, { kind: 'preview' }>;
type DesignPreview = Extract<PreparedDesign, { kind: 'preview' }>;
type Size = PackedSize['from'];

/** The tries for a taller bin: each one stops at the first change that needs more height. */
const MAX_HEIGHTS = 10;
const LONGEST = CUTOUT_CHANGE_LIMITS.BIN_UNITS.max;

type Refusal = { readonly refused: Extract<PreparedDesign, { kind: 'refused' }> };

interface Held {
  readonly prepared: DesignPreview;
  readonly pockets: PocketPreview;
}

export type PackedDesign =
  | (Held & {
      readonly packed: PackedSize;
      /** The pack names the cutout fill, which the write must then keep as shown. */
      readonly fills: boolean;
    })
  | Refusal;

const sizeOf = (params: Settings): Size => ({
  width: Number(params.width),
  depth: Number(params.depth),
});
const area = (size: Size): number => size.width * size.depth;
const words = (size: Size): string => `${size.width} x ${size.depth} grid units`;
const isSide = ({ path }: RoomChange): boolean => path === 'width' || path === 'depth';
const pocketsIn = (params: Settings): readonly Cutout[] =>
  (params.cutouts as readonly Cutout[] | undefined) ?? [];
const walls = (issues: readonly PlaceIssue[]): readonly PlaceIssue[] =>
  issues.filter(({ kind }) => kind === 'wall');

const refuse = (reason: string): Refusal => ({
  refused: {
    kind: 'refused',
    data: { outcome: 'refused', path: 'pack', reason: reason.slice(0, 400) },
  },
});
const NAMED = 5;
/** Why no pack helps pockets that it leaves past the floor. */
function leaves(ids: readonly string[]): Refusal {
  const names = ids.slice(0, NAMED).map((id) => JSON.stringify(id));
  const more = ids.length > NAMED ? ` and ${ids.length - NAMED} more pockets` : '';
  return refuse(
    `The pack leaves ${names.join(', ')}${more} past the floor. A locked pocket stays where it is, so the reader unlocks it or moves it in the cutout editor first. Other pockets need smaller sizes or a second bin.`
  );
}
const reasonOf = ({ refused }: Refusal): string =>
  refused.data.outcome === 'refused' ? refused.data.reason : '';

/** The length of each pocket with its copies, or of its whole group, since a pack moves those as one. */
function spans(pockets: readonly Cutout[]): readonly number[] {
  const units = new Map<string, Cutout[]>();
  for (const pocket of pockets) {
    const unit = pocket.groupId ?? pocket.id;
    units.set(unit, [...(units.get(unit) ?? []), ...expandCutoutArray(pocket)]);
  }
  return [...units.values()].map((unit) =>
    Math.max(
      Math.max(...unit.map((c) => c.x + c.width)) - Math.min(...unit.map((c) => c.x)),
      Math.max(...unit.map((c) => c.y + c.depth)) - Math.min(...unit.map((c) => c.y))
    )
  );
}

/** The square floors to pack on when the bin is too small, from what the pockets take up. */
function squares(from: Size, laid: Settings): readonly Size[] {
  const cell = Number(laid.gridUnitMm);
  const pockets = pocketsIn(laid);
  const cells = pockets
    .flatMap((pocket) => expandCutoutArray(pocket))
    .reduce((sum, copy) => sum + (copy.width * copy.depth) / cell ** 2, 0);
  const least = Math.max(
    from.width,
    from.depth,
    Math.ceil(Math.sqrt(cells)),
    ...spans(pockets).map((mm) => Math.ceil(mm / cell))
  );
  const sides = [1, 2, 4].map((times) => Math.min(LONGEST, times * least));
  return [...new Set(sides)].map((side) => ({ width: side, depth: side }));
}

/**
 * A design change that packs its pockets, at the smallest bin that holds them. A bin whose floor
 * holds them only shrinks within its own footprint, so its place in a layout still fits. One that
 * must grow is searched on a square, since rows as wide as a narrow floor pack into one long bin.
 */
export function preparePackOn(
  callId: string,
  open: Settings | null,
  input: ProposeDesignChangesInput,
  pack: PackOption,
  base: DesignPreview,
  design: DesignRules
): PackedDesign {
  const { summary, pockets = [] } = input;
  const rules = pocketRulesOf(design);
  const fit = { kind: 'fit' as const, ...pack };
  const from = sizeOf(base.params);

  let raised: readonly RoomChange[] = [];
  let prepared: PreparedDesign = base;
  let laid = layPocketsOut(callId, base.params, pockets, summary, design);
  for (let tries = 0; tries < MAX_HEIGHTS && laid.kind === 'refused' && laid.room; tries++) {
    raised = laid.room.filter((change) => !isSide(change));
    prepared = prepareDesignChanges(open, input, design, raised);
    if (prepared.kind === 'refused') return { refused: prepared };
    laid = layPocketsOut(callId, prepared.params, pockets, summary, design);
  }
  if (laid.kind === 'refused') return { refused: laid };
  const { params } = laid;
  if (pocketsIn(params).length === 0) return refuse('The bin has no pockets to pack.');
  if (!rules.offFloor(params).grows) {
    return refuse(
      'This bin has a custom footprint, which a pack does not size. Pack the pockets on it with arrange.<n> in propose_cutout_changes.'
    );
  }

  const wallsBefore = walls(rules.issues(base.params));
  const packAt = ({ width, depth }: Size): Held | Refusal => {
    const sized = prepareDesignChanges(open, input, design, [
      ...raised,
      { path: 'width', value: width },
      { path: 'depth', value: depth },
    ]);
    if (sized.kind === 'refused') return { refused: sized };
    const ran = preparePocketsOn(callId, sized.params, pockets, summary, design, pack);
    if (ran.kind === 'refused') return { refused: ran };
    // The pack leaves a locked pocket where it is, past the new floor or close to its wall.
    const past = rules.offFloor(ran.params).ids;
    if (past.length > 0) return leaves(past);
    const every = new Map(pocketsIn(ran.params).map(({ id }) => [id, 'pack']));
    const close = addedIssue(wallsBefore, walls(rules.issues(ran.params)), every);
    if (close !== undefined) return refuse(`The pack ${issueWhat(close)}.`);
    return { prepared: sized, pockets: ran };
  };
  const smallestOn = (floor: Size): Size =>
    rules.smallestBin({ ...params, ...floor }, fit) ?? floor;
  /** The pockets that a pack on this floor leaves past it. */
  const pastOn = (floor: Size): readonly string[] =>
    rules.offFloor(rules.arrange({ ...params, ...floor }, fit)).ids;

  let blocked: string | null = null;
  const least = smallestOn(from);
  let held = packAt(least);
  if ('refused' in held && pastOn(from).length === 0) {
    blocked = `The pockets would fit ${words(least)}, but the app refuses that size: ${reasonOf(held)}`;
    if (area(least) < area(from)) held = packAt(from);
  } else if ('refused' in held) {
    for (const floor of squares(from, params)) {
      const size = smallestOn(floor);
      const past = pastOn(size);
      held = past.length === 0 ? packAt(size) : leaves(past);
      if (past.length === 0) break;
    }
  }
  if ('refused' in held) return held;

  const to = sizeOf(held.prepared.params);
  const onlyPacks =
    input.set.length === 0 && pockets.length === 0 && input.compartmentSizes === undefined;
  const stood =
    onlyPacks &&
    rules.offFloor(base.params).ids.length === 0 &&
    // A tool set keeps the overlap of its finger channel, so only a check that the pack ends counts.
    rules.issues(base.params).length <= rules.issues(held.pockets.params).length;
  if (stood && area(to) === area(from)) {
    return refuse(
      blocked ??
        `The bin is already the smallest that holds its pockets, at ${words(from)}. Smaller pockets, or a smaller pitch in a repeat, would make room.`
    );
  }
  const fills = raised.some(({ path }) => path === 'cutoutConfig.topOffset');
  return { ...held, packed: { from, to }, fills };
}
