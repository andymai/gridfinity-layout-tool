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
import type { PreparedPockets } from './designPockets';

type PocketPreview = Extract<PreparedPockets, { kind: 'preview' }>;
type DesignPreview = Extract<PreparedDesign, { kind: 'preview' }>;
type Size = PackedSize['from'];

/** The tries for a taller bin: each one stops at the first change that needs more height. */
const MAX_HEIGHTS = 10;
/** The bin sizes that a pack tries, smallest first, when the app refuses the size before. */
const MAX_SIZES = 16;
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
const square = (side: number): Size => ({
  width: Math.min(LONGEST, side),
  depth: Math.min(LONGEST, side),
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

const key = (size: Size): string => `${size.width}x${size.depth}`;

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
  let laid = layPocketsOut(callId, base.params, pockets, summary, design);
  for (let tries = 0; tries < MAX_HEIGHTS && laid.kind === 'refused' && laid.room; tries++) {
    raised = laid.room.filter((change) => !isSide(change));
    const prepared = prepareDesignChanges(open, input, design, raised);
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

  // A small square comes first, as a pack on a long floor can give one long row.
  const side = Math.max(from.width, from.depth, rules.packSide(params));
  const largest = square(LONGEST);
  const tried = new Set<string>();
  let refusedAt: { readonly size: Size; readonly refusal: Refusal } | null = null;
  let held: Held | null = null;
  for (const floor of [from, square(side), square(2 * side), largest]) {
    for (const size of rules.packSizes({ ...params, ...floor }, fit, MAX_SIZES)) {
      if (tried.has(key(size))) continue;
      if (tried.size === MAX_SIZES) break;
      tried.add(key(size));
      const packed = packAt(size);
      if (!('refused' in packed)) {
        held = packed;
        break;
      }
      refusedAt ??= { size, refusal: packed };
    }
    if (held !== null || tried.size === MAX_SIZES) break;
  }
  const blocked =
    refusedAt &&
    `The pockets would fit ${words(refusedAt.size)}, but the app refuses that size: ${reasonOf(refusedAt.refusal)}`;
  if (held === null) {
    if (blocked !== null) return refuse(blocked);
    const packed = rules.arrange({ ...params, ...largest }, { kind: 'arrange', ...pack });
    return leaves(rules.offFloor(packed).ids);
  }

  const to = sizeOf(held.prepared.params);
  const onlyPacks =
    input.set.length === 0 &&
    pockets.length === 0 &&
    input.compartmentSizes === undefined &&
    input.compartmentMerges === undefined;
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
