import type { ProposeDesignChangesData } from '@/agent/contract';
import { prepareCutoutChanges } from '@/agent/reader/cutoutChanges';
import type { CutoutRules, PocketRow, PreparedCutouts } from '@/agent/reader/cutoutChanges';
import type { DesignRules } from '@/agent/reader/designChanges';
import { clearGhostPockets, showGhostPockets } from '@/features/bin-designer';
import { useDesignPreviewStore } from '@/features/bin-designer/store/designPreview';
import { pocketPath } from '@/agent/reader/settingsPatch';
import type { Settings } from './designCallShared';
import { cutoutRules } from './cutoutRules';

/** The ops that keep their own call: their room, cost and order rules are the pocket tool's. */
const OWN_CALL = /^(arrange|align|distribute|center|fit|applyFix|smooth)\./;

const refusal = (path: string | null, reason: string): ProposeDesignChangesData => ({
  outcome: 'refused',
  path,
  reason,
});

/** The pocket changes of a design change, as the model sent them; null when it has none. */
export function pocketsOf(input: unknown): readonly unknown[] | null {
  const pockets = (input as { pockets?: unknown } | null)?.pockets;
  return Array.isArray(pockets) && pockets.length > 0 ? pockets : null;
}

// The ids that new pockets get, by call, so the card, the preview and Apply name one pocket.
const newIds = new Map<string, string[]>();
let baseRules: { readonly design: DesignRules; readonly rules: CutoutRules } | null = null;

function rulesFor(callId: string, design: DesignRules): CutoutRules {
  if (baseRules?.design !== design) baseRules = { design, rules: cutoutRules(design) };
  const base = baseRules.rules;
  const ids = newIds.get(callId) ?? [];
  newIds.set(callId, ids);
  let next = 0;
  const stable = (make: () => string) => (): string => {
    if (next === ids.length) ids.push(make());
    return ids[next++];
  };
  return { ...base, newId: stable(() => base.newId()), newSetId: stable(() => base.newSetId()) };
}

/** Forgets the ids of a call that Apply wrote, so a new call starts fresh. */
export function forgetPocketIds(callId: string): void {
  newIds.delete(callId);
}

export type PreparedPockets =
  | Extract<PreparedCutouts, { kind: 'preview' }>
  | { readonly kind: 'refused'; readonly data: ProposeDesignChangesData };

/**
 * A design change's pockets, run on the design as its settings leave it, so a
 * pocket can go into a bin that the same change makes solid, or a set into a
 * bin that it makes bigger. A refusal names the pocket change by its place in
 * `pockets`.
 */
export function preparePocketsOn(
  callId: string,
  params: Settings,
  pockets: readonly unknown[],
  summary: string,
  design: DesignRules
): PreparedPockets {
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
  if (!(params as { base?: { solid?: unknown } }).base?.solid) {
    return {
      kind: 'refused',
      data: refusal(
        'pockets',
        'The design is not a solid bin after these settings, so its floor cuts no pockets. Set style to solid in the same set.'
      ),
    };
  }
  const prepared = prepareCutoutChanges(
    params,
    { summary, set: pockets },
    rulesFor(callId, design)
  );
  if (prepared.kind === 'refused') {
    const { path, reason } = prepared.data as { path: string | null; reason: string };
    return { kind: 'refused', data: refusal(path === null ? 'pockets' : pocketPath(path), reason) };
  }
  return prepared;
}

let stopGhosts: (() => void) | null = null;

/** Ends the ghost pockets that a design change with pockets shows. */
export function endPocketGhosts(): void {
  stopGhosts?.();
  stopGhosts = null;
  clearGhostPockets();
}

/** Shows a design change's pockets as ghosts over its preview; they end with the preview. */
export function showPocketGhosts(rows: readonly PocketRow[]): void {
  endPocketGhosts();
  showGhostPockets({
    target: 'bin',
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
