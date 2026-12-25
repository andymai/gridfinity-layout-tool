import type {
  PackOption,
  PackedSize,
  ProposeDesignChangesInput,
  RoomChange,
} from '@/agent/contract';
import { prepareDesignChanges } from '@/agent/changes/designChanges';
import type { DesignRules, PreparedDesign } from '@/agent/changes/designChanges';
import type { Settings } from './designCallShared';
import { pocketRulesOf, preparePocketsOn } from './designPockets';
import type { PreparedPockets } from './designPockets';

type PocketPreview = Extract<PreparedPockets, { kind: 'preview' }>;
type DesignPreview = Extract<PreparedDesign, { kind: 'preview' }>;
type Size = PackedSize['from'];

/** The room of one tool set can need a second room for the arrangement beside it. */
const MAX_ROOMS = 3;

interface Held {
  readonly prepared: DesignPreview;
  readonly pockets: PocketPreview;
}

export type PackedDesign =
  | (Held & { readonly packed: PackedSize })
  | { readonly refused: Extract<PreparedDesign, { kind: 'refused' }> };

const sizeOf = (params: Settings): Size => ({
  width: Number(params.width),
  depth: Number(params.depth),
});
const area = (size: Size): number => size.width * size.depth;
const words = (size: Size): string => `${size.width} x ${size.depth} grid units`;

const refuse = (reason: string): PackedDesign => ({
  refused: { kind: 'refused', data: { outcome: 'refused', path: 'pack', reason } },
});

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
  const { pack: _pack, ...rest } = input;
  const pockets = input.pockets ?? [];
  const rules = pocketRulesOf(design);

  const attempt = (
    sizes: readonly RoomChange[]
  ): Held | { readonly refused: PreparedDesign; readonly room?: readonly RoomChange[] } => {
    const prepared =
      sizes.length === 0
        ? base
        : prepareDesignChanges(open, { ...rest, set: [...input.set, ...sizes] }, design);
    if (prepared.kind === 'refused') return { refused: prepared };
    const ran = preparePocketsOn(callId, prepared.params, pockets, input.summary, design, pack);
    return ran.kind === 'refused'
      ? { refused: ran, ...(ran.room ? { room: ran.room } : {}) }
      : { prepared, pockets: ran };
  };

  if (pockets.length === 0 && !(base.params.cutouts as readonly unknown[] | undefined)?.length) {
    return refuse('The bin has no pockets to pack.');
  }
  let sizes: readonly RoomChange[] = [];
  let held = attempt(sizes);
  for (let room = 0; room < MAX_ROOMS && 'refused' in held && held.room; room++) {
    const next = held.room;
    sizes = [...sizes.filter(({ path }) => !next.some((change) => change.path === path)), ...next];
    held = attempt(sizes);
  }
  if ('refused' in held) {
    return held.refused.kind === 'refused' ? { refused: held.refused } : refuse('Nothing to pack.');
  }

  const from = sizeOf(base.params);
  const size = sizeOf(held.prepared.params);
  const side = Math.max(size.width, size.depth);
  const within = sizes.length === 0 ? size : { width: side, depth: side };
  const least = rules.smallestBin({ ...held.pockets.params, ...within }, { kind: 'fit', ...pack });
  let blocked: string | null = null;
  if (least !== null && area(least) < area(size)) {
    const tighter = attempt([
      ...sizes.filter(({ path }) => path !== 'width' && path !== 'depth'),
      { path: 'width', value: least.width },
      { path: 'depth', value: least.depth },
    ]);
    if ('refused' in tighter) {
      const why = tighter.refused.kind === 'refused' ? tighter.refused.data : null;
      blocked = `The pockets would fit ${words(least)}, but the app refuses that size: ${why?.outcome === 'refused' ? why.reason : ''}`;
    } else {
      held = tighter;
    }
  }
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
      (
        blocked ??
        `The bin is already the smallest that holds its pockets, at ${words(from)}. Smaller pockets, or a smaller pitch in a repeat, would make room.`
      ).slice(0, 400)
    );
  }
  return { ...held, packed: { from, to } };
}
