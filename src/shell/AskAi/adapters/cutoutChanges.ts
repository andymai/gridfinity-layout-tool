import type { BrowserCall, PreparedCall } from '@/agent/client/session';
import { PROPOSE_CUTOUT_CHANGES } from '@/agent/contract';
import type { ProposeCutoutChangesData } from '@/agent/contract';
import { prepareCutoutChanges } from '@/agent/reader/cutoutChanges';
import type { CutoutRules } from '@/agent/reader/cutoutChanges';
import type { PocketRow, PreparedCutouts } from '@/agent/reader/cutoutPrepared';
import type { DesignCallData } from '@/features/ask-ai/utils/designCalls';
import { photoOutlinesRevision } from '@/features/ask-ai/utils/photoOutlineStore';
import { clearGhostPockets, showGhostPockets, useDesignerStore } from '@/features/bin-designer';
import { useDesignPreviewStore } from '@/features/bin-designer/store/designPreview';
import {
  applyDesignPreview,
  clearDesignPreview,
  startDesignPreview,
} from '@/features/bin-designer/utils/designPreview';
import type { BinParams } from '@/features/bin-designer/types';
import { sameJson } from '@/shared/utils/stableJson';
import { useLayoutStore } from '@/core/store/layout';
import { useSettingsStore } from '@/core/store/settings';
import { meshOutlinesRevision } from '@/shared/generation/meshOutlines';
import { cutoutRules } from './cutoutRules';
import {
  identityOf,
  openBin,
  sameDesign,
  sameParams,
  summaryOf,
  stepFrom,
  undos,
  variantsOf,
} from './designCallShared';
import { markWritten } from './appliedBuild';
import { changeChecksOf } from './designCheck';
import { DESIGN_RULES } from './designerChanges';
import { stablePocketIds } from './pocketIds';

let rules: CutoutRules | null = null;
const cutoutRulesNow = (): CutoutRules => (rules ??= cutoutRules(DESIGN_RULES));

const refusal = (path: string | null, reason: string): ProposeCutoutChangesData => ({
  outcome: 'refused',
  path,
  reason,
});

const SAME = refusal(null, 'The floor already has these pockets, so nothing would change.');
const SAME_RAISED = refusal(
  null,
  'The floor already has these raised shapes, so nothing would change.'
);

const SAME_SMALLEST = refusal(
  null,
  'The floor already has these pockets where a fit packs them, and the bin is already the smallest that holds them, so nothing would change.'
);

const isRaised = (input: unknown): boolean =>
  (input as { board?: unknown } | null)?.board === 'raised';

const sameOf = (input: unknown, smallest?: true): ProposeCutoutChangesData =>
  isRaised(input) ? SAME_RAISED : smallest ? SAME_SMALLEST : SAME;

const pocketIds = stablePocketIds();

/** The rules for one call: its new pockets take the same ids each time it is prepared. */
const rulesFor = (callId: string): CutoutRules => pocketIds.rulesFor(callId, cutoutRulesNow());

const NOT_SOLID = refusal(
  null,
  'The open design is not a solid bin, so its floor cuts no pockets. Make the bin solid first.'
);

/** The last call prepared, with what its rules read: the same again gives the same result. */
let held: {
  readonly callId: string;
  readonly input: unknown;
  readonly reads: readonly unknown[];
  readonly prepared: PreparedCutouts;
} | null = null;

/**
 * The card, the preview and Apply each prepare here, so each refuses the same
 * way. A call prepares once while the design and what its rules read stay as
 * they were: cleanups can take seconds of the main thread.
 */
function prepareNow(callId: string, input: unknown): PreparedCutouts {
  const open = openBin();
  // Raised shapes stand in a hollow bin, so the raised rules give their own lock.
  if (open !== null && !isRaised(input) && !useDesignerStore.getState().params.base.solid) {
    return { kind: 'refused', data: NOT_SOLID };
  }
  const reads = [
    open?.params ?? null,
    useDesignerStore.getState().ui.halfGridMode,
    useLayoutStore.getState().layout.printBedSize,
    useSettingsStore.getState().settings.printSettings.nozzleSizeMm,
    meshOutlinesRevision(),
    photoOutlinesRevision(),
  ];
  if (
    held?.callId === callId &&
    held.input === input &&
    held.reads.every((value, i) => value === reads[i])
  ) {
    return held.prepared;
  }
  const prepared = prepareCutoutChanges(open?.params ?? null, input, rulesFor(callId));
  held = { callId, input, reads, prepared };
  return prepared;
}

const settled = (
  base: Omit<PreparedCall, 'data' | 'unavailable'>,
  data: ProposeCutoutChangesData
): PreparedCall => ({
  ...base,
  data: null,
  unavailable: false,
  settled: data,
});

/** Prepares pocket changes on the floor of the design open in the bin designer, for its card. */
export async function prepareCutoutCall(
  call: BrowserCall,
  attempt = 0
): Promise<PreparedCall | null> {
  if (call.name !== PROPOSE_CUTOUT_CHANGES) return null;
  const base = {
    id: call.id,
    kind: 'change' as const,
    title: summaryOf(call.input),
    preview: null,
  };
  const state = useDesignerStore.getState();
  if (state.itemKind !== 'bin') {
    return settled(
      base,
      refusal(null, 'The open design is not a parametric bin, so it has no pockets to change here.')
    );
  }
  const variants = await variantsOf(state.currentDesignId);
  if (identityOf(useDesignerStore.getState()) !== identityOf(state)) {
    if (attempt < 2) return prepareCutoutCall(call, attempt + 1);
    return settled(
      base,
      refusal(null, 'The open design kept changing while the app read it. Nothing changed.')
    );
  }
  if (variants.variant) {
    return settled(
      base,
      refusal(
        null,
        'The open design is a variant of another design, which sets its pockets. Change the parent design instead.'
      )
    );
  }
  const open = openBin();
  const prepared = prepareNow(call.id, call.input);
  if (prepared.kind === 'refused') return settled(base, prepared.data);
  // A fit can find a smaller bin for pockets that already sit where it packs them.
  if (prepared.rows.length === 0 && prepared.room === undefined) {
    return settled(base, sameOf(call.input, prepared.smallest));
  }
  const checks = await changeChecksOf(
    prepared.params as unknown as BinParams,
    (open?.params ?? null) as BinParams | null
  );
  if (identityOf(useDesignerStore.getState()) !== identityOf(state) || !sameParams(open)) {
    if (attempt < 2) return prepareCutoutCall(call, attempt + 1);
    return settled(
      base,
      refusal(null, 'The open design kept changing while the app read it. Nothing changed.')
    );
  }
  const data: DesignCallData = {
    tool: 'design',
    pockets: true,
    input: call.input,
    target: 'open',
    designId: open?.id ?? null,
    session: open?.session ?? null,
    name: null,
    changes: prepared.changes,
    plan: null,
    ...checks,
  };
  return { ...base, data, unavailable: false };
}

const ghostsOf = (rows: readonly PocketRow[], input: unknown) => ({
  target: isRaised(input) ? ('raised' as const) : ('bin' as const),
  added: rows.filter((r) => r.kind === 'add').flatMap((r) => (r.after ? [r.after] : [])),
  moved: rows.filter((r) => r.kind === 'change').flatMap((r) => (r.after ? [r.after] : [])),
  removed: rows.filter((r) => r.kind === 'remove').map((r) => r.id),
});

let stopGhosts: (() => void) | null = null;

function endGhosts(): void {
  stopGhosts?.();
  stopGhosts = null;
  clearGhostPockets();
}

/** Shows the change as ghost pockets on the board, over a preview of the design with them. */
export function previewCutoutCall(call: PreparedCall): void {
  const data = call.data as DesignCallData | null;
  // A card that Apply took can show again before its answer comes; it previews nothing new.
  if (data?.tool !== 'design' || data.pockets !== true || undos.has(call.id)) return;
  const prepared = prepareNow(call.id, data.input);
  if (prepared.kind !== 'preview' || !sameDesign(openBin(), data)) return;
  endGhosts();
  startDesignPreview(prepared.params as unknown as BinParams);
  showGhostPockets(ghostsOf(prepared.rows, data.input));
  // The ghosts go with the preview: a hand edit, Undo or a switch away ends both.
  stopGhosts = useDesignPreviewStore.subscribe((preview) => {
    if (preview.session?.phase !== 'open') endGhosts();
  });
}

export function clearCutoutCallPreview(): void {
  endGhosts();
  if (useDesignPreviewStore.getState().session?.phase === 'open') clearDesignPreview();
}

const sameRows = (
  data: DesignCallData,
  prepared: Extract<PreparedCutouts, { kind: 'preview' }>
): boolean => sameJson(data.changes, prepared.changes);

/** With `watchBuild`, `waitForAppliedBuild` must take the build after it. */
export async function applyCutoutCall(
  call: PreparedCall,
  watchBuild = false,
  signal?: AbortSignal
): Promise<ProposeCutoutChangesData> {
  // From here to the write nothing waits, so a Stop before this line changes nothing.
  signal?.throwIfAborted();
  const data = call.data as DesignCallData;
  const open = openBin();
  if (open === null || !sameDesign(open, data)) {
    return refusal(null, 'Nothing changed: the reader opened another design before applying.');
  }
  const prepared = prepareNow(call.id, data.input);
  if (prepared.kind === 'refused') return prepared.data;
  if (prepared.rows.length === 0 && prepared.room === undefined) {
    return sameOf(data.input, prepared.smallest);
  }
  if (!sameRows(data, prepared)) {
    return refusal(
      null,
      'The floor changed since the card showed these changes, so nothing changed. Read it again with read_my_cutouts and propose the changes again.'
    );
  }
  if (prepared.rows.length === 0) {
    // Nothing to write, so no transaction and no undo step: only the smaller bin to name.
    clearCutoutCallPreview();
    const live = useDesignerStore.getState().params;
    return {
      outcome: 'applied',
      added: 0,
      changed: 0,
      removed: 0,
      room: prepared.room,
      ...(await changeChecksOf(live, live)),
    };
  }
  const before = useDesignerStore.getState().params;
  const write = (): void => {
    const store = useDesignerStore.getState();
    if (store.itemKind !== 'bin' || !sameDesign(openBin(), data)) return;
    store.startTransaction();
    store.setParams(prepared.patch);
    store.commitTransaction();
  };
  endGhosts();
  if (!applyDesignPreview(write)) write();
  if (useDesignerStore.getState().params === before) {
    return refusal(null, 'The designer did not take the changes. Nothing changed.');
  }
  if (watchBuild) markWritten(call.id);
  pocketIds.forget(call.id);
  undos.set(call.id, { designId: open.id, step: stepFrom(before), layoutStep: null });
  const count = (kind: PocketRow['kind']): number =>
    prepared.rows.filter((r) => r.kind === kind).length;
  const checks = await changeChecksOf(useDesignerStore.getState().params, before);
  return {
    outcome: 'applied',
    added: count('add'),
    changed: count('change'),
    removed: count('remove'),
    ...(prepared.room ? { room: prepared.room } : {}),
    ...(prepared.smallest ? { smallest: true } : {}),
    ...checks,
  };
}
