import type { BrowserCall, PreparedCall } from '@/agent/client/session';
import { PROPOSE_DESIGN_CHANGES, proposeDesignChangesInput } from '@/agent/contract';
import type { PackedSize, ProposeDesignChangesData } from '@/agent/contract';
import { prepareDesignChanges } from '@/agent/changes/designChanges';
import {
  identityOf,
  openBin,
  sameDesign,
  sameParams,
  summaryOf,
  undos,
  variantsOf,
} from './designCallShared';
import { markOpening, markWritten } from './appliedBuild';
import { intoParams, keptUnits, replacePatch } from './designInto';
import { changeChecksOf } from './designCheck';
import type { Settings } from './designCallShared';
import type { PreparedDesign } from '@/agent/changes/designChanges';
import { batch } from '@/core/cqrs';
import { useHistoryStore } from '@/core/cqrs/undo/historyStore';
import { isOk } from '@/core/result';
import { useLayoutStore, useLibraryStore } from '@/core/store';
import type { Bin } from '@/core/types';
import { designId as toDesignId } from '@/core/types';
import { registerChangeOwner } from '@/features/ask-ai/adapter';
import type { ChangeBuild, ChangeOwner } from '@/features/ask-ai/adapter';
import type { DesignCallData, DesignInto, DesignPlan } from '@/features/ask-ai/utils/designCalls';
import { useDesignerStore } from '@/features/bin-designer';
import { createDesign } from './designCreate';
import { useDesignPreviewStore } from '@/features/bin-designer/store/designPreview';
// The controller, not designPreviewApi: a second importer moves the API into the startup chunk.
import {
  applyDesignPreview,
  clearDesignPreview,
  startDesignPreview,
} from '@/features/bin-designer/utils/designPreview';
import {
  defaultsForNewDesign,
  paramsNeedHalfGridMode,
} from '@/features/bin-designer/store/helpers';
import type { BinParams } from '@/features/bin-designer/types';
import { deriveInteriorCard, hasMovedWalls } from '@/features/bin-designer/types/interior';
import { isPartialMask } from '@/shared/utils/cellMask';
import { registerDesign, loadRegistry } from '@/features/bin-designer/store/customBinRegistry';
import { earlierFootprints } from '@/features/bin-designer/store/earlierFootprints';
import { planSiblingCascade } from '@/features/design-linking/domain/linkingRules';
import { supportBreaks } from '@/features/design-linking/domain/resizeSupport';
import type { Footprints } from '@/features/design-linking/domain/syncOperations';
import { factsOf, placementPlan, sizeOf, updateOf } from './designPlacement';
import type { Size } from './designPlacement';
import { getEnglishText } from '@/i18n';
import type { Mutations } from '@/shared/contexts';
import { useSharedPreviewStore } from '@/core/store/sharedPreview';
import { resolveCollabMode } from '@/shared/hooks/useCollabMode';
import { cutoutWallHeightMm } from '@/shared/utils/cutoutFill';
import { sameJson } from '@/shared/utils/stableJson';
import { copiesOf } from '@/features/bin-designer/utils/cutoutArrangeRules';
import { designRules, FILL_PATHS } from '@/features/bin-designer/utils/designRules';
import { compartmentSizeText } from '@/features/bin-designer/utils/compartmentSizePlan';
import { preparePackOn } from './designPack';
import * as Pockets from './designPockets';
import { holdPocketOutlines } from './pocketFindings';

// Not getCollabMode: a second importer keeps it in the startup chunk.
function sharedLive(): boolean {
  const { activeLayoutId, entries } = useLibraryStore.getState().library;
  const active = entries.find((entry) => entry.id === activeLayoutId);
  return resolveCollabMode(useSharedPreviewStore.getState().sharedPreview, active?.cloudShare)
    .isCollaborative;
}

export const DESIGN_RULES = {
  ...designRules({
    defaults: () => defaultsForNewDesign() as unknown as Settings,
    // The designer's checks word their errors for the reader; the model reads them in English.
    t: getEnglishText,
  }),
  layoutTools: true,
};

const refusal = (path: string | null, reason: string): ProposeDesignChangesData => ({
  outcome: 'refused',
  path,
  reason,
});

const SAME = refusal(null, 'The open design already has these values, so nothing would change.');

/**
 * What a change does to the placed bins that link to the design: those that
 * resize, those that stay size-locked, and those that unlink because their new
 * size does not fit where they stand.
 */
function linkedPlan(id: string | null, before: Settings, after: Settings, variantBins: number) {
  // A save of the design rewrites its variants whatever the change, so their bins always count.
  const plan: DesignPlan = { resize: 0, locked: 0, unlink: 0, variantBins, collab: false };
  const size = sizeOf(after);
  const was = sizeOf(before);
  if (id === null || sameJson(size, was)) return { plan, resize: [], unlink: [] };
  const { layout } = useLayoutStore.getState();
  const linked = layout.bins.filter((bin) => bin.linkedDesignId === id);
  const footprints = [was, ...earlierFootprints(id)];
  const cascade = planSiblingCascade(linked, size, layout, footprints);
  const placed = placementPlan(cascade.syncable, size, layout, footprints);
  // Each support reads the design, so the changed design's facts after the
  // resize are compared with the saved facts before it.
  const facts = factsOf(after);
  const broken = supportBreaks(layout, placed.layout, toDesignId(id), (saved) =>
    saved === undefined ? undefined : facts
  );
  const resize = placed.resize.filter((bin) => !broken.has(bin.id));
  const unlink = [...placed.unlink, ...placed.resize.filter((bin) => broken.has(bin.id))];
  return {
    plan: {
      ...plan,
      resize: resize.length,
      locked: cascade.locked.length,
      unlink: unlink.length,
      variantBins,
      collab: sharedLive(),
    },
    resize,
    unlink,
  };
}

/** The open design that a new design can go into instead, unless it is a variant. */
async function intoOf(proposed: Settings): Promise<DesignInto | undefined> {
  const state = useDesignerStore.getState();
  const open = openBin();
  if (open === null) return undefined;
  const variants = await variantsOf(open.id);
  if (
    variants.variant ||
    identityOf(useDesignerStore.getState()) !== identityOf(state) ||
    !sameParams(open)
  ) {
    return undefined;
  }
  const after = intoParams(open.params, proposed);
  // The card previews and checks the proposal as it is, so the open design must build the same bin.
  if (!sameJson(keptUnits(proposed), keptUnits(after))) return undefined;
  return {
    designId: open.id,
    session: open.session,
    name: state.designName,
    plan: linkedPlan(open.id, open.params, after, variants.variantBins).plan,
  };
}

function targetOf(input: unknown): DesignCallData['target'] {
  const target = (input as { target?: unknown } | null)?.target;
  return target === 'new' || target === 'copy' ? target : 'open';
}

/** The change prepared on the open design; its pockets, if any, run on the design after it. */
function prepareNow(
  callId: string,
  input: unknown
): {
  open: ReturnType<typeof openBin>;
  prepared: PreparedDesign;
  pockets: Extract<Pockets.PreparedPockets, { kind: 'preview' }> | null;
  packed?: PackedSize;
  /** The pack names the cutout fill, as a change of it does. */
  fills?: boolean;
} {
  const open = openBin();
  let prepared = prepareDesignChanges(open?.params ?? null, input, DESIGN_RULES);
  if (prepared.kind !== 'preview') return { open, prepared, pockets: null };
  const list = Pockets.pocketsOf(input);
  const asked = proposeDesignChangesInput.safeParse(input);
  const pack = asked.success ? asked.data.pack : undefined;
  let pockets: Pockets.PreparedPockets;
  let packed: PackedSize | undefined;
  let fills = false;
  if (asked.success && pack !== undefined) {
    const result = preparePackOn(
      callId,
      open?.params ?? null,
      asked.data,
      pack,
      prepared,
      DESIGN_RULES
    );
    if ('refused' in result) return { open, prepared: result.refused, pockets: null };
    ({ prepared, pockets, packed, fills } = result);
  } else if (list !== null) {
    pockets = Pockets.preparePocketsOn(
      callId,
      prepared.params,
      list,
      summaryOf(input),
      DESIGN_RULES
    );
  } else {
    return { open, prepared, pockets: null };
  }
  if (pockets.kind === 'refused') return { open, prepared: pockets, pockets: null };
  // One write: the pocket patch is whole top-level values on top of the settings.
  const merged = {
    ...prepared,
    params: pockets.params,
    patch: { ...prepared.patch, ...pockets.patch },
  };
  return { open, prepared: merged, pockets, fills, ...(packed ? { packed } : {}) };
}

const nothingMoves = (prepared: PreparedDesign, pockets: { rows: readonly unknown[] } | null) =>
  prepared.kind === 'preview' && prepared.changes.length === 0 && (pockets?.rows.length ?? 0) === 0;

const PACK_ONLY = { summary: 'Pack the pockets', target: 'open', set: [], pack: {} };

// The search runs with no click and on the main thread, so its work has a limit.
const MAX_SEARCH_WORK = 20_000;
// What one start costs before it packs a pocket, counted in pockets.
const START_WORK = 10;

/** A locked pocket can make every start give one bin, so the search then ends on none of them early. */
function packSearchFits({ params, ui }: ReturnType<typeof useDesignerStore.getState>): boolean {
  const starts = params.width * params.depth * (ui.halfGridMode ? 4 : 1);
  return starts * (START_WORK + copiesOf(params.cutouts, true).length) <= MAX_SEARCH_WORK;
}

/**
 * Whether the card of a pack would shrink the open bin. False also for a bin
 * whose search would block the page. The card itself has no such limit.
 */
export async function packsSmaller(): Promise<boolean> {
  if ((await variantsOf(useDesignerStore.getState().currentDesignId)).variant) return false;
  const release = await holdPocketOutlines(useDesignerStore.getState().params);
  try {
    const state = useDesignerStore.getState();
    if (state.itemKind !== 'bin' || !packSearchFits(state)) return false;
    const { packed } = prepareNow('pack-starter', PACK_ONLY);
    if (packed === undefined) return false;
    const { from, to } = packed;
    return to.width * to.depth < from.width * from.depth;
  } finally {
    release();
  }
}

/** Prepares a design change on the design open in the bin designer, for its card. */
export async function prepareDesignCall(
  call: BrowserCall,
  attempt = 0
): Promise<PreparedCall | null> {
  if (call.name !== PROPOSE_DESIGN_CHANGES) return null;
  const base = {
    id: call.id,
    kind: 'change' as const,
    title: summaryOf(call.input),
    preview: null,
  };
  const target = targetOf(call.input);
  const state = useDesignerStore.getState();
  const live = target !== 'new';
  if (live && state.itemKind !== 'bin') {
    return {
      ...base,
      data: null,
      unavailable: false,
      settled: refusal(
        null,
        'The open design is not a parametric bin (for example a tool rack, an imported model or an assembly), so its settings do not change here.'
      ),
    };
  }
  const variants = live ? await variantsOf(state.currentDesignId) : null;
  // The reader can open another design while the variant read runs.
  if (identityOf(useDesignerStore.getState()) !== identityOf(state)) {
    if (attempt < 2) return prepareDesignCall(call, attempt + 1);
    return {
      ...base,
      data: null,
      unavailable: false,
      settled: refusal(
        null,
        'The open design kept changing while the app read it. Nothing changed.'
      ),
    };
  }
  if (variants?.variant === true) {
    return {
      ...base,
      data: null,
      unavailable: false,
      settled: refusal(
        null,
        target === 'copy'
          ? 'The open design is a variant of another design, which sets its settings. Open the parent design in Bins and copy it instead.'
          : 'The open design is a variant of another design, which sets its settings. Change the parent design instead.'
      ),
    };
  }
  const { open, prepared, pockets, packed } = prepareNow(call.id, call.input);
  if (prepared.kind === 'refused') {
    return { ...base, data: null, unavailable: false, settled: prepared.data };
  }
  if (nothingMoves(prepared, pockets) && target === 'open') {
    return { ...base, data: null, unavailable: false, settled: SAME };
  }
  const designId = live ? (open?.id ?? null) : null;
  const plan =
    target === 'open' && open
      ? linkedPlan(designId, open.params, prepared.params, variants?.variantBins ?? 0).plan
      : null;
  const checks = await changeChecksOf(
    prepared.params as unknown as BinParams,
    live ? ((open?.params ?? null) as BinParams | null) : null
  );
  if (
    live &&
    (identityOf(useDesignerStore.getState()) !== identityOf(state) || !sameParams(open))
  ) {
    if (attempt < 2) return prepareDesignCall(call, attempt + 1);
    return {
      ...base,
      data: null,
      unavailable: false,
      settled: refusal(
        null,
        'The open design kept changing while the app read it. Nothing changed.'
      ),
    };
  }
  // Read last: no await runs between it and the card.
  const into =
    target === 'new' && prepared.more === undefined ? await intoOf(prepared.params) : undefined;
  const data: DesignCallData = {
    tool: 'design',
    input: call.input,
    target,
    designId,
    session: live ? (open?.session ?? null) : null,
    name: prepared.name,
    ...(target === 'copy' ? { source: state.designName } : {}),
    changes: prepared.changes,
    sizes: sizesOf(call.input, prepared.params),
    ...(pockets ? { pocketChanges: pockets.changes } : {}),
    ...(packed ? { packed } : {}),
    plan,
    ...(prepared.more
      ? { more: prepared.more.map(({ name, changes }) => ({ name, changes })) }
      : {}),
    ...(into ? { into } : {}),
    ...checks,
  };
  return { ...base, data, unavailable: false };
}

/** The final sizes that a sized grid has, also where they are those of the open bin, which no row shows. */
function sizesOf(input: unknown, params: Settings): DesignCallData['sizes'] {
  const asked = proposeDesignChangesInput.safeParse(input);
  if (!asked.success || asked.data.compartmentSizes === undefined) return undefined;
  return compartmentSizeText(params as unknown as BinParams);
}

const samePlan = (a: DesignPlan, b: DesignPlan): boolean =>
  a.resize === b.resize && a.locked === b.locked && a.unlink === b.unlink && a.collab === b.collab;

/**
 * The registry entry of a design, from its applied settings, as the autosave
 * writes it a second later, so the layout reads the new facts at once.
 */
function refreshRegistry(id: string, settings: Settings): void {
  const ref = loadRegistry().find((entry) => entry.id === id);
  if (ref === undefined) return;
  const { name, updatedAt } = ref;
  registerDesign({ id: ref.id, name, updatedAt, params: settings as unknown as BinParams });
}

/** Shows a design change in the designer's preview canvas, as Apply would make it. */
export function previewDesignCall(call: PreparedCall): void {
  const data = call.data as DesignCallData | null;
  if (data?.tool !== 'design') return;
  // A card that Apply took can show again before its answer comes. Its pockets now
  // have new ids, so a preview would ghost them again.
  if (data.pocketChanges !== undefined && undos.has(call.id)) return;
  const { open, prepared, pockets } = prepareNow(call.id, data.input);
  if (prepared.kind !== 'preview') return;
  if (data.target !== 'new' && !sameDesign(open, data)) return;
  startDesignPreview(prepared.params as unknown as BinParams);
  // A new design shows whole in its preview; the open one marks its pocket changes as ghosts.
  if (pockets && data.target === 'open') Pockets.showPocketGhosts(pockets.rows);
}

/** Ends a preview that still waits for the reader; one that Apply took stays until its build. */
export function clearDesignCallPreview(): void {
  Pockets.endPocketGhosts();
  if (useDesignPreviewStore.getState().session?.phase === 'open') clearDesignPreview();
}

function resizeLinked(
  mutations: Mutations,
  size: Size,
  before: Footprints,
  resize: readonly Bin[],
  unlink: readonly Bin[]
): { resized: number; unlinked: number } {
  let resized = 0;
  let unlinked = 0;
  const unlinkBin = (bin: Bin): void => {
    if (isOk(mutations.updateBin(bin.id, { linkedDesignId: null }))) unlinked += 1;
  };
  batch(() => {
    for (const bin of resize) {
      // A bin that the layout refuses at its new size does not keep a link to a size it lacks.
      if (isOk(mutations.updateBin(bin.id, updateOf(bin, size, before)))) resized += 1;
      else unlinkBin(bin);
    }
    for (const bin of unlink) unlinkBin(bin);
  });
  return { resized, unlinked };
}

/**
 * Applies a design change that the reader approved. The changes run again on
 * the design as it is now; the designer writes them in one transaction, so
 * one Undo reverts them, and the linked bins of the open layout resize in one
 * layout batch, unless the layout is shared live, where the room's copy wins.
 * With `watchBuild`, `waitForAppliedBuild` must take the build after it.
 */
export async function applyDesignCall(
  call: PreparedCall,
  mutations: Mutations,
  watchBuild = false,
  signal?: AbortSignal
): Promise<ProposeDesignChangesData> {
  // From here to a write in the open design nothing waits, so a Stop before this line changes nothing.
  signal?.throwIfAborted();
  const data = call.data as DesignCallData;
  const { open, prepared, pockets, packed, fills } = prepareNow(call.id, data.input);
  if (prepared.kind === 'refused') return prepared.data;
  if (!sameJson(data.packed ?? null, packed ?? null)) {
    return refusal(
      'pack',
      'The bin changed since the card showed its packed size, so nothing changed. Propose the change again to show the new size.'
    );
  }
  if (pockets && !sameJson(data.pocketChanges ?? [], pockets.changes)) {
    return refusal(
      'pockets',
      'The pockets changed since the card showed these changes, so nothing changed. Read the pockets again and propose the changes again.'
    );
  }
  if (!sameJson(data.sizes ?? null, sizesOf(data.input, prepared.params) ?? null)) {
    return refusal(
      'compartmentSizes',
      'The bin changed since the card showed these compartment sizes, so they would come out at other sizes, and nothing changed. Propose the change again to show the new sizes.'
    );
  }
  const counts = {
    ...(pockets ? { pockets: Pockets.pocketCounts(pockets.rows) } : {}),
    ...(packed ? { packed } : {}),
  };
  const copy = data.target === 'copy';
  if (data.target !== 'new' && (open === null || !sameDesign(open, data))) {
    return refusal(null, 'Nothing changed: the reader opened another design before applying.');
  }
  if (call.alternative === true && data.target === 'new' && data.into !== undefined) {
    const into = data.into;
    if (open === null || !sameDesign(open, into)) {
      return refusal(null, 'Nothing changed: the reader opened another design before applying.');
    }
    const shown = intoParams(open.params, prepared.params);
    if (!sameJson(keptUnits(prepared.params), keptUnits(shown))) {
      return refusal(
        null,
        'The open design now has other grid, height, magnet or nozzle settings than the bin that the card showed, so nothing changed. Make a new design instead, or propose the change again.'
      );
    }
    const planned = linkedPlan(open.id, open.params, shown, into.plan.variantBins);
    if (!samePlan(planned.plan, into.plan)) {
      return refusal(
        null,
        'The placed bins that link to the open design changed since the card showed its plan, so nothing changed. Propose the change again to show the new plan.'
      );
    }
    const patch = replacePatch(open.params, shown);
    if (Object.keys(patch).length === 0) return SAME;
    return writeOpen(call, mutations, watchBuild, {
      open,
      design: into,
      patch,
      shown,
      keepFill: true,
      planned,
      // The pocket counts compare with a new design, not with the pockets that this replaces.
      result: { replaced: true },
    });
  }
  if (data.target !== 'open' || open === null) {
    clearDesignCallPreview();
    const made = await createDesign(
      [{ name: prepared.name ?? 'Untitled', params: prepared.params }, ...(prepared.more ?? [])],
      copy ? data : null,
      signal
    );
    Pockets.forgetPocketIds(call.id);
    if (made.outcome !== 'applied') return made;
    if (watchBuild && made.designId !== undefined) markOpening(call.id, made.designId);
    const from = copy ? ((open?.params ?? null) as BinParams | null) : null;
    const checks = await changeChecksOf(prepared.params as unknown as BinParams, from);
    return { ...made, ...(copy ? { copy: true as const } : {}), ...counts, ...checks };
  }
  if (nothingMoves(prepared, pockets)) return SAME;
  const planned = linkedPlan(open.id, open.params, prepared.params, data.plan?.variantBins ?? 0);
  if (data.plan !== null && !samePlan(planned.plan, data.plan)) {
    return refusal(
      null,
      'The placed bins that link to this design changed since the card showed its plan, so nothing changed. Propose the change again to show the new plan.'
    );
  }
  const asked = proposeDesignChangesInput.safeParse(data.input);
  const namesFill = asked.success && asked.data.set.some((change) => FILL_PATHS.has(change.path));
  return writeOpen(call, mutations, watchBuild, {
    open,
    design: data,
    patch: prepared.patch,
    shown: prepared.params,
    keepFill: namesFill || fills === true,
    planned,
    result: counts,
  });
}

interface OpenWrite {
  readonly open: NonNullable<ReturnType<typeof openBin>>;
  readonly design: Pick<DesignCallData, 'designId' | 'session'>;
  readonly patch: Settings;
  /** The design that the card showed, which the write must store. */
  readonly shown: Settings;
  /** Write the shown cutout fill even where `setParams` would hold the old one. */
  readonly keepFill: boolean;
  readonly planned: ReturnType<typeof linkedPlan>;
  readonly result: Partial<Extract<ProposeDesignChangesData, { outcome: 'applied' }>>;
}

async function writeOpen(
  call: PreparedCall,
  mutations: Mutations,
  watchBuild: boolean,
  { open, design, patch, shown, keepFill, planned, result }: OpenWrite
): Promise<ProposeDesignChangesData> {
  const before = useDesignerStore.getState().params;
  const shownParams = shown as unknown as BinParams;
  const asked = proposeDesignChangesInput.safeParse((call.data as DesignCallData).input);
  const sized = asked.success && asked.data.compartmentSizes !== undefined;
  const write = (): void => {
    const store = useDesignerStore.getState();
    if (store.itemKind !== 'bin' || !sameDesign(openBin(), design)) return;
    store.startTransaction();
    store.setParams(patch);
    // setParams holds a fill kept from the floor; the fill that the card showed goes in after
    // it, as the fill control writes one. The DesignerPage puts the layout's units back on
    // each write, so the fill goes in only on the wall that the card showed.
    const now = useDesignerStore.getState().params;
    if (
      keepFill &&
      cutoutWallHeightMm(now) === cutoutWallHeightMm(shownParams) &&
      now.cutoutConfig.topOffset !== shownParams.cutoutConfig.topOffset
    ) {
      store.updateCutoutConfig({ topOffset: shownParams.cutoutConfig.topOffset });
    }
    const moved = hasMovedWalls(useDesignerStore.getState().params.compartments);
    const wasMoved = hasMovedWalls(before.compartments);
    // The card of a sized grid names the interior that it opens.
    if (moved ? sized || !wasMoved : sized && wasMoved) {
      useDesignerStore.setState((state) => {
        state.ui.interiorCard = deriveInteriorCard(state.params.style, state.params.compartments);
      });
    }
    if (result.replaced === true) {
      // Another design takes the open one's place, so the designer resets its view as a load does.
      useDesignerStore.setState((state) => {
        state.ui.halfGridMode = paramsNeedHalfGridMode(state.params);
        state.ui.shapeEditorOpen = isPartialMask(state.params.cellMask);
        state.ui.bodyTypeMemory = null;
      });
    }
    store.commitTransaction();
  };
  Pockets.endPocketGhosts();
  if (!applyDesignPreview(write)) write();
  if (useDesignerStore.getState().params === before) {
    return refusal(null, 'The designer did not take the changes. Nothing changed.');
  }
  if (watchBuild) markWritten(call.id);
  Pockets.forgetPocketIds(call.id);
  // The card's decisions stand: the bins resize and unlink as its plan says.
  const moved = planned.plan.collab
    ? { resized: 0, unlinked: 0 }
    : resizeLinked(
        mutations,
        sizeOf(shown),
        [sizeOf(open.params), ...(open.id === null ? [] : earlierFootprints(open.id))],
        planned.resize,
        planned.unlink
      );
  if (open.id !== null) {
    refreshRegistry(open.id, useDesignerStore.getState().params as unknown as Settings);
  }
  undos.set(call.id, {
    designId: open.id,
    paramsBefore: before,
    layoutStep:
      moved.resized + moved.unlinked > 0
        ? (useHistoryStore.getState().past.at(-1)?.layout ?? null)
        : null,
  });
  const checks = await changeChecksOf(useDesignerStore.getState().params, before);
  return { outcome: 'applied', created: false, ...moved, ...result, ...checks };
}

const BUILD: Readonly<Record<string, ChangeBuild>> = {
  idle: 'building',
  generating: 'building',
  complete: 'built',
  error: 'failed',
};

/**
 * The owner of design changes for the Ask AI panel: the build of the preview
 * that a card shows, and the Undo of an Applied row, which shows while the
 * change is on top of the designer's history, in that design.
 */
export const designOwner: ChangeOwner = {
  subscribe(listener: () => void): () => void {
    const stops = [
      useDesignerStore.subscribe(listener),
      useHistoryStore.subscribe(listener),
      useDesignPreviewStore.subscribe(listener),
    ];
    return () => {
      for (const stop of stops) stop();
    };
  },
  build(): ChangeBuild | null {
    const session = useDesignPreviewStore.getState().session;
    if (session?.phase !== 'open') return null;
    return BUILD[session.generation.status] ?? 'building';
  },
  buildError(): string | null {
    const session = useDesignPreviewStore.getState().session;
    return session?.phase === 'open' ? session.error : null;
  },
  canUndo(callId: string): boolean {
    const record = undos.get(callId);
    if (record === undefined) return false;
    const state = useDesignerStore.getState();
    // One Undo reverts both steps, so both must still be the last of their histories.
    return (
      (record.designId === null || state.currentDesignId === record.designId) &&
      state.history.past.at(-1)?.params === record.paramsBefore &&
      (record.layoutStep === null ||
        useHistoryStore.getState().past.at(-1)?.layout === record.layoutStep)
    );
  },
  undo(callId: string): boolean {
    const record = undos.get(callId);
    if (record === undefined || !designOwner.canUndo(callId)) return false;
    useDesignerStore.getState().undo();
    // The linked bins resized in the same Apply, so they go back with it.
    if (record.layoutStep !== null) useHistoryStore.getState().undo();
    return true;
  },
};

registerChangeOwner('design', designOwner);
