import { OWN_CALL_HEADS } from '@/agent/contract';
import type {
  GrownSize,
  PackOption,
  ProposeDesignChangesData,
  ProposeDesignChangesInput,
  RoomChange,
} from '@/agent/contract';
import { PACK_HEAD, layOut, prepareCutoutChanges, preparePack } from '@/agent/reader/cutoutChanges';
import type { CutoutRules } from '@/agent/reader/cutoutChanges';
import type { PocketRow, PreparedCutouts, RefusedCutouts } from '@/agent/reader/cutoutPrepared';
import { prepareDesignChanges } from '@/agent/changes/designChanges';
import type { DesignRules, PreparedDesign } from '@/agent/changes/designChanges';
import { clearGhostPockets, showGhostPockets } from '@/features/bin-designer';
import { useDesignPreviewStore } from '@/features/bin-designer/store/designPreview';
import { pocketPath } from '@/agent/changes/settingsPatch';
import { sameJson } from '@/shared/utils/stableJson';
import type { Settings } from './designCallShared';
import { cutoutRules } from './cutoutRules';
import { stablePocketIds } from './pocketIds';

type DesignPreview = Extract<PreparedDesign, { kind: 'preview' }>;

/** The ops that keep their own call: their room, cost and order rules are the pocket tool's. */
const OWN_CALL = new RegExp(`^(${OWN_CALL_HEADS.join('|')})\\.`);

const refusal = (path: string | null, reason: string): ProposeDesignChangesData => ({
  outcome: 'refused',
  path,
  reason,
});

const pocketIds = stablePocketIds();
let baseRules: { readonly design: DesignRules; readonly rules: CutoutRules } | null = null;

export function pocketRulesOf(design: DesignRules): CutoutRules {
  if (baseRules?.design !== design) baseRules = { design, rules: cutoutRules(design) };
  return baseRules.rules;
}

const rulesFor = (callId: string, design: DesignRules): CutoutRules =>
  pocketIds.rulesFor(callId, pocketRulesOf(design));

/** Forgets the ids of a call that Apply wrote, so a new call starts fresh. */
export function forgetPocketIds(callId: string): void {
  pocketIds.forget(callId);
}

export interface PocketsRefused {
  readonly kind: 'refused';
  readonly data: ProposeDesignChangesData;
  /** The settings that would make room for the pockets. */
  readonly room?: readonly RoomChange[];
}

export type PreparedPockets = Extract<PreparedCutouts, { kind: 'preview' }> | PocketsRefused;

/** Why the changes do not run on this design, before any of them does. */
function pocketsProblem(
  params: Settings,
  pockets: readonly unknown[],
  packs: boolean
): PocketsRefused | null {
  const own = pockets
    .map((change) => (change as { path?: unknown } | null)?.path)
    .find((path): path is string => typeof path === 'string' && OWN_CALL.test(path));
  if (own !== undefined) {
    return {
      kind: 'refused',
      data: refusal(
        pocketPath(own),
        'Arrange, fit, applyFix and smooth go in their own propose_cutout_changes call, after the design change.'
      ),
    };
  }
  if ((params as { base?: { solid?: unknown } }).base?.solid) return null;
  return {
    kind: 'refused',
    data: refusal(
      packs ? 'pack' : 'pockets',
      'The design is not a solid bin after these settings, so its floor cuts no pockets. Set style to solid in the same set.'
    ),
  };
}

function asRefused(
  prepared: RefusedCutouts,
  list: 'pockets' | 'raised' = 'pockets'
): PocketsRefused {
  const { path, reason, room } = prepared.data as {
    path: string | null;
    reason: string;
    room?: readonly RoomChange[];
  };
  const where = path === PACK_HEAD ? 'pack' : path === null ? list : pocketPath(path, list);
  return { kind: 'refused', data: refusal(where, reason), ...(room ? { room } : {}) };
}

/** The design with the pocket changes made, for a pack to measure; see `layOut`. */
export function layPocketsOut(
  callId: string,
  params: Settings,
  pockets: readonly unknown[],
  summary: string,
  design: DesignRules
): { readonly kind: 'laid'; readonly params: Settings } | PocketsRefused {
  const problem = pocketsProblem(params, pockets, true);
  if (problem !== null) return problem;
  const laid = layOut(params, { summary, set: pockets }, rulesFor(callId, design));
  return laid.kind === 'laid' ? laid : asRefused(laid);
}

/**
 * A design change's pockets, run on the design as its settings leave it, so a
 * pocket can go into a bin that the same change makes solid, or a set into a
 * bin that it makes bigger. A refusal names the pocket change by its place in
 * `pockets`. `pack` packs every pocket after the changes.
 */
export function preparePocketsOn(
  callId: string,
  params: Settings,
  pockets: readonly unknown[],
  summary: string,
  design: DesignRules,
  pack?: PackOption
): PreparedPockets {
  const problem = pocketsProblem(params, pockets, pack !== undefined);
  if (problem !== null) return problem;
  const input = { summary, set: pockets };
  const rules = rulesFor(callId, design);
  const prepared = pack
    ? preparePack(params, input, pack, rules)
    : prepareCutoutChanges(params, input, rules);
  return prepared.kind === 'refused' ? asRefused(prepared) : prepared;
}

/**
 * A design change's raised shapes, run on the design as its settings leave it, so a
 * peg can stand in a bin that the same change makes taller or hollow.
 */
export function prepareRaisedOn(
  callId: string,
  params: Settings,
  raised: readonly unknown[],
  summary: string,
  design: DesignRules
): PreparedPockets {
  const input = { summary, board: 'raised', set: raised };
  const prepared = prepareCutoutChanges(params, input, rulesFor(callId, design));
  return prepared.kind === 'refused' ? asRefused(prepared, 'raised') : prepared;
}

const TOOL_SET = pocketPath('toolSet.');
const SIZE_PATHS: ReadonlySet<string> = new Set(['width', 'depth', 'height']);

const binSizeOf = (params: Settings): GrownSize['from'] => ({
  width: Number(params.width),
  depth: Number(params.depth),
  height: Number(params.height),
});

function sizesThatMove(grown: GrownSize | undefined): object | null {
  if (grown === undefined) return null;
  const { from, to } = grown;
  const footprint = [from.width, from.depth, to.width, to.depth];
  const height = [from.height, to.height];
  return {
    footprint: from.width === to.width && from.depth === to.depth ? null : footprint,
    height: from.height === to.height ? null : height,
  };
}

export const sameGrowth = (shown: GrownSize | undefined, now: GrownSize | undefined): boolean =>
  sameJson(sizesThatMove(shown), sizesThatMove(now));

function setsRoom(input: ProposeDesignChangesInput, room: readonly RoomChange[]): boolean {
  const named = new Set(input.set.map(({ path }) => path));
  const needs = new Set<string>(room.map(({ path }) => path));
  const footprint = named.has('width') || named.has('depth');
  return (needs.has('width') && footprint) || (needs.has('height') && named.has('height'));
}

export function preparePocketsGrowing(
  callId: string,
  open: Settings | null,
  input: ProposeDesignChangesInput,
  base: DesignPreview,
  design: DesignRules
): {
  readonly prepared: DesignPreview;
  readonly pockets: PreparedPockets;
  readonly grown?: GrownSize;
  readonly fills: boolean;
} {
  const { pockets: list = [], summary } = input;
  const first = preparePocketsOn(callId, base.params, list, summary, design);
  const asIs = { prepared: base, pockets: first, fills: false };
  if (first.kind !== 'refused' || first.data.outcome !== 'refused') return asIs;
  const { data, room } = first;
  if (!data.path?.startsWith(TOOL_SET) || room === undefined || setsRoom(input, room)) return asIs;
  const sized = prepareDesignChanges(open, input, design, room);
  if (sized.kind === 'refused') return asIs;
  const pockets = preparePocketsOn(callId, sized.params, list, summary, design);
  if (pockets.kind === 'refused') return asIs;
  return {
    prepared: { ...sized, moved: sized.moved.filter(({ path }) => !SIZE_PATHS.has(path)) },
    pockets,
    grown: { from: binSizeOf(base.params), to: binSizeOf(sized.params) },
    fills: room.some(({ path }) => path === 'cutoutConfig.topOffset'),
  };
}

let stopGhosts: (() => void) | null = null;

/** Ends the ghost pockets that a design change with pockets shows. */
export function endPocketGhosts(): void {
  stopGhosts?.();
  stopGhosts = null;
  clearGhostPockets();
}

/** Shows a design change's pockets or raised shapes as ghosts over its preview; they end with it. */
export function showPocketGhosts(rows: readonly PocketRow[], raised = false): void {
  endPocketGhosts();
  showGhostPockets({
    target: raised ? 'raised' : 'bin',
    added: rows.filter((r) => r.kind === 'add').flatMap((r) => (r.after ? [r.after] : [])),
    moved: rows.filter((r) => r.kind === 'change').flatMap((r) => (r.after ? [r.after] : [])),
    removed: rows.filter((r) => r.kind === 'remove').map((r) => r.id),
  });
  stopGhosts = useDesignPreviewStore.subscribe((preview) => {
    if (preview.session?.phase !== 'open') endPocketGhosts();
  });
}

/** How many pockets a prepared change adds, changes and removes. */
export function pocketCounts(rows: readonly PocketRow[]): {
  added: number;
  changed: number;
  removed: number;
} {
  const count = (kind: PocketRow['kind']): number => rows.filter((r) => r.kind === kind).length;
  return { added: count('add'), changed: count('change'), removed: count('remove') };
}
