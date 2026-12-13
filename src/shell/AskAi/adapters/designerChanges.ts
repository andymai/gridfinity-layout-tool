import type { BrowserCall, PreparedCall } from '@/agent/client/session';
import { PROPOSE_DESIGN_CHANGES, proposeDesignChangesInput } from '@/agent/contract';
import type { ProposeDesignChangesData } from '@/agent/contract';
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
import { changeChecksOf } from './designCheck';
import type { Settings } from './designCallShared';
import type { PreparedDesign } from '@/agent/changes/designChanges';
import { batch } from '@/core/cqrs';
import { useHistoryStore } from '@/core/cqrs/undo/historyStore';
import { isOk } from '@/core/result';
import { useLayoutStore, useLibraryStore } from '@/core/store';
import type { Bin, Layout } from '@/core/types';
import { designId as toDesignId } from '@/core/types';
import { registerChangeOwner } from '@/features/ask-ai/adapter';
import type { ChangeBuild, ChangeOwner } from '@/features/ask-ai/adapter';
import type { DesignCallData, DesignPlan } from '@/features/ask-ai/utils/designCalls';
import { saveDesign, useDesignerStore } from '@/features/bin-designer';
import { settleDesignSaves } from '@/features/bin-designer/hooks/designSaveGate';
import { useDesignPreviewStore } from '@/features/bin-designer/store/designPreview';
// The controller, not designPreviewApi: a second importer moves the API into the startup chunk.
import {
  applyDesignPreview,
  clearDesignPreview,
  startDesignPreview,
} from '@/features/bin-designer/utils/designPreview';
import { defaultsForNewDesign } from '@/features/bin-designer/store/helpers';
import type { BinParams } from '@/features/bin-designer/types';
import {
  loadRegistry,
  registryEdgeFields,
  registryHeightFields,
  registryKnifeRestFields,
  registryOverhangFields,
  registrySlantFields,
  registrySplitFields,
  upsertRegistryEntry,
} from '@/features/bin-designer/store/customBinRegistry';
import { STAGING_ID } from '@/core/constants';
import { planSiblingCascade } from '@/features/design-linking/domain/linkingRules';
import { resizeOrder, supportBreaks } from '@/features/design-linking/domain/resizeSupport';
import { createBinSyncUpdate } from '@/features/design-linking/domain/syncOperations';
import { getEnglishTranslation } from '@/i18n';
import type { TFunction } from '@/i18n';
import type { Mutations } from '@/shared/contexts';
import { buildDesignerUrl, dispatchSyntheticPopstate } from '@/shared/hooks/useDesignerRouting';
import { useSharedPreviewStore } from '@/core/store/sharedPreview';
import { resolveCollabMode } from '@/shared/hooks/useCollabMode';
import type { LinkedSlantFacts } from '@/shared/utils/placedSlant';
import { canPlaceBin } from '@/shared/utils/validationPlacement';
import { cutoutWallHeightMm } from '@/features/bin-designer/utils/cutoutFill';
import { sameSettings } from '@/agent/changes/settingsPatch';
import { designRules, FILL_PATHS } from '@/features/bin-designer/utils/designRules';
import * as Pockets from './designPockets';

// Not getCollabMode: a second importer keeps it in the startup chunk.
function sharedLive(): boolean {
  const { activeLayoutId, entries } = useLibraryStore.getState().library;
  const active = entries.find((entry) => entry.id === activeLayoutId);
  return resolveCollabMode(useSharedPreviewStore.getState().sharedPreview, active?.cloudShare)
    .isCollaborative;
}

// The designer's checks word their errors for the reader; the model reads them in English.
const english: TFunction = (key, vars) =>
  (getEnglishTranslation(key) ?? key).replace(/\{(\w+)\}/g, (_, name: string) =>
    String(vars?.[name] ?? '')
  );

export const DESIGN_RULES = designRules({
  defaults: () => defaultsForNewDesign() as unknown as Settings,
  t: english,
});

const refusal = (path: string | null, reason: string): ProposeDesignChangesData => ({
  outcome: 'refused',
  path,
  reason,
});

const SAME = refusal(null, 'The open design already has these values, so nothing would change.');

/** What the placed bins of a design read from it, as the design would be after the change. */
function factsOf(settings: Settings): LinkedSlantFacts {
  const params = settings as unknown as BinParams;
  return {
    ...registrySlantFields(params).slant,
    width: params.width,
    depth: params.depth,
    height: params.height,
    flatBase: registryHeightFields(params).socketless === true,
    fractionalEdgeX: params.fractionalEdgeX,
    fractionalEdgeY: params.fractionalEdgeY,
  };
}

const sizeOf = (params: Settings) => ({
  width: Number(params.width),
  depth: Number(params.depth),
  height: Number(params.height),
});

type Size = ReturnType<typeof sizeOf>;

/**
 * Resizes the bins one by one on a copy of the layout, in the order that the
 * resize runs, with the placement checks of `bin.update`: the drawer, its
 * height, the bins stacked on top and the blocked areas. A bin that does not
 * fit unlinks, as the sync dialog does.
 */
function placementPlan(syncable: readonly Bin[], size: Size, layout: Layout) {
  const update = createBinSyncUpdate(size);
  let bins = layout.bins;
  const resize: Bin[] = [];
  const unlink: Bin[] = [];
  for (const bin of resizeOrder(syncable, size, layout)) {
    // A resize drops an explicit overhang, as bin.update does.
    const { overhang: _dropped, ...moved } = { ...bin, ...update };
    const rect = { x: moved.x, y: moved.y, width: moved.width, depth: moved.depth };
    const fits =
      bin.layerId === STAGING_ID ||
      canPlaceBin({ ...rect, height: moved.height }, bin.layerId, { ...layout, bins }, bin.id)
        .valid;
    if (!fits) {
      unlink.push(bin);
      continue;
    }
    resize.push(bin);
    bins = bins.map((other) => (other.id === bin.id ? moved : other));
  }
  return { resize, unlink, layout: { ...layout, bins } };
}

/**
 * What a change does to the placed bins that link to the design: those that
 * resize, those that stay size-locked, and those that unlink because their new
 * size does not fit where they stand.
 */
function linkedPlan(id: string | null, before: Settings, after: Settings, variantBins: number) {
  // A save of the design rewrites its variants whatever the change, so their bins always count.
  const plan: DesignPlan = { resize: 0, locked: 0, unlink: 0, variantBins, collab: false };
  const size = sizeOf(after);
  const same =
    size.width === Number(before.width) &&
    size.depth === Number(before.depth) &&
    size.height === Number(before.height);
  if (id === null || same) return { plan, resize: [], unlink: [] };
  const { layout } = useLayoutStore.getState();
  const linked = layout.bins.filter((bin) => bin.linkedDesignId === id);
  const cascade = planSiblingCascade(linked, size, layout);
  const placed = placementPlan(cascade.syncable, size, layout);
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

/**
 * Whether the design is a variant, which its parent sets, and how many placed
 * bins link to its own variants, which a save of it rewrites. A variant whose
 * parent is gone is an ordinary design, as the designer's variant lock has it.
 */
const targetOf = (input: unknown): 'open' | 'new' =>
  (input as { target?: unknown } | null)?.target === 'new' ? 'new' : 'open';

/** The change prepared on the open design; its pockets, if any, run on the design after it. */
function prepareNow(
  callId: string,
  input: unknown
): {
  open: ReturnType<typeof openBin>;
  prepared: PreparedDesign;
  pockets: Extract<Pockets.PreparedPockets, { kind: 'preview' }> | null;
} {
  const open = openBin();
  const prepared = prepareDesignChanges(open?.params ?? null, input, DESIGN_RULES);
  const list = Pockets.pocketsOf(input);
  if (prepared.kind !== 'preview' || list === null) return { open, prepared, pockets: null };
  const pockets = Pockets.preparePocketsOn(
    callId,
    prepared.params,
    list,
    summaryOf(input),
    DESIGN_RULES
  );
  if (pockets.kind === 'refused') return { open, prepared: pockets, pockets: null };
  // One write: the pocket patch is whole top-level values on top of the settings.
  const merged = {
    ...prepared,
    params: pockets.params,
    patch: { ...prepared.patch, ...pockets.patch },
  };
  return { open, prepared: merged, pockets };
}

const nothingMoves = (prepared: PreparedDesign, pockets: { rows: readonly unknown[] } | null) =>
  prepared.kind === 'preview' && prepared.changes.length === 0 && (pockets?.rows.length ?? 0) === 0;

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
  if (target === 'open' && state.itemKind !== 'bin') {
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
  const variants = target === 'open' ? await variantsOf(state.currentDesignId) : null;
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
        'The open design is a variant of another design, which sets its settings. Change the parent design instead.'
      ),
    };
  }
  const { open, prepared, pockets } = prepareNow(call.id, call.input);
  if (prepared.kind === 'refused') {
    return { ...base, data: null, unavailable: false, settled: prepared.data };
  }
  if (nothingMoves(prepared, pockets) && target === 'open') {
    return { ...base, data: null, unavailable: false, settled: SAME };
  }
  const designId = target === 'open' ? (open?.id ?? null) : null;
  const plan =
    target === 'open' && open
      ? linkedPlan(designId, open.params, prepared.params, variants?.variantBins ?? 0).plan
      : null;
  const checks = await changeChecksOf(
    prepared.params as unknown as BinParams,
    target === 'open' ? ((open?.params ?? null) as BinParams | null) : null
  );
  if (
    target === 'open' &&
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
  const data: DesignCallData = {
    tool: 'design',
    input: call.input,
    target,
    designId,
    session: target === 'open' ? (open?.session ?? null) : null,
    name: prepared.name,
    changes: prepared.changes,
    ...(pockets ? { pocketChanges: pockets.changes } : {}),
    plan,
    ...checks,
  };
  return { ...base, data, unavailable: false };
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
  const params = settings as unknown as BinParams;
  upsertRegistryEntry({
    ...ref,
    width: params.width,
    depth: params.depth,
    height: params.height,
    ...registryEdgeFields(params),
    ...registryHeightFields(params),
    ...registryOverhangFields(params),
    ...registrySplitFields(params),
    ...registrySlantFields(params),
    ...registryKnifeRestFields(params),
  });
}

/** Shows a design change in the designer's preview canvas, as Apply would make it. */
export function previewDesignCall(call: PreparedCall): void {
  const data = call.data as DesignCallData | null;
  if (data?.tool !== 'design') return;
  // A card that Apply took can show again before its answer comes. Its pockets now
  // have new ids, so a preview would ghost them again.
  if (Pockets.pocketsOf(data.input) !== null && undos.has(call.id)) return;
  const { open, prepared, pockets } = prepareNow(call.id, data.input);
  if (prepared.kind !== 'preview') return;
  if (data.target === 'open' && !sameDesign(open, data)) return;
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
  resize: readonly Bin[],
  unlink: readonly Bin[]
): { resized: number; unlinked: number } {
  let resized = 0;
  let unlinked = 0;
  const update = createBinSyncUpdate(size);
  const unlinkBin = (bin: Bin): void => {
    if (isOk(mutations.updateBin(bin.id, { linkedDesignId: null }))) unlinked += 1;
  };
  batch(() => {
    for (const bin of resize) {
      // A bin that the layout refuses at its new size does not keep a link to a size it lacks.
      if (isOk(mutations.updateBin(bin.id, update))) resized += 1;
      else unlinkBin(bin);
    }
    for (const bin of unlink) unlinkBin(bin);
  });
  return { resized, unlinked };
}

async function createDesign(name: string, params: Settings): Promise<ProposeDesignChangesData> {
  // The open design shows the new one as a preview; the new design opens in its place.
  clearDesignCallPreview();
  if (!(await settleDesignSaves())) {
    return refusal(
      null,
      'The edits to the open design did not save, so the app made no new design. Nothing changed.'
    );
  }
  const saved = await saveDesign({
    name,
    params: params as unknown as BinParams,
    thumbnail: null,
    exportFileNameConfig: null,
  });
  if (!isOk(saved)) return refusal(null, 'The app could not save the new design.');
  window.history.pushState({ designId: saved.value.id }, '', buildDesignerUrl(saved.value.id));
  dispatchSyntheticPopstate();
  return {
    outcome: 'applied',
    created: true,
    designId: saved.value.id,
    resized: 0,
    unlinked: 0,
  };
}

/**
 * Applies a design change that the reader approved. The changes run again on
 * the design as it is now; the designer writes them in one transaction, so
 * one Undo reverts them, and the linked bins of the open layout resize in one
 * layout batch, unless the layout is shared live, where the room's copy wins.
 */
export async function applyDesignCall(
  call: PreparedCall,
  mutations: Mutations
): Promise<ProposeDesignChangesData> {
  const data = call.data as DesignCallData;
  const { open, prepared, pockets } = prepareNow(call.id, data.input);
  if (prepared.kind === 'refused') return prepared.data;
  if (pockets && !sameSettings(data.pocketChanges ?? [], pockets.changes)) {
    return refusal(
      'pockets',
      'The pockets changed since the card showed these changes, so nothing changed. Read the pockets again and propose the changes again.'
    );
  }
  const counts = pockets ? { pockets: Pockets.pocketCounts(pockets.rows) } : {};
  if (data.target === 'new') {
    const made = await createDesign(prepared.name ?? 'Untitled', prepared.params);
    Pockets.forgetPocketIds(call.id);
    if (made.outcome !== 'applied') return made;
    const checks = await changeChecksOf(prepared.params as unknown as BinParams, null);
    return { ...made, ...counts, ...checks };
  }
  if (open === null || !sameDesign(open, data)) {
    return refusal(null, 'Nothing changed: the reader opened another design before applying.');
  }
  if (nothingMoves(prepared, pockets)) return SAME;
  const planned = linkedPlan(open.id, open.params, prepared.params, data.plan?.variantBins ?? 0);
  if (data.plan !== null && !samePlan(planned.plan, data.plan)) {
    return refusal(
      null,
      'The placed bins that link to this design changed since the card showed its plan, so nothing changed. Propose the change again to show the new plan.'
    );
  }
  const before = useDesignerStore.getState().params;
  const asked = proposeDesignChangesInput.safeParse(data.input);
  const namesFill = asked.success && asked.data.set.some((change) => FILL_PATHS.has(change.path));
  const write = (): void => {
    const store = useDesignerStore.getState();
    if (store.itemKind !== 'bin' || !sameDesign(openBin(), data)) return;
    store.startTransaction();
    store.setParams(prepared.patch);
    // setParams holds a fill kept from the floor; a fill that the change names goes in after
    // it, as the fill control writes one. The DesignerPage puts the layout's units back on
    // each write, so the fill goes in only on the wall that the card showed.
    const shown = prepared.params as unknown as BinParams;
    const now = useDesignerStore.getState().params;
    if (
      namesFill &&
      cutoutWallHeightMm(now) === cutoutWallHeightMm(shown) &&
      now.cutoutConfig.topOffset !== shown.cutoutConfig.topOffset
    ) {
      store.updateCutoutConfig({ topOffset: shown.cutoutConfig.topOffset });
    }
    store.commitTransaction();
  };
  Pockets.endPocketGhosts();
  if (!applyDesignPreview(write)) write();
  if (useDesignerStore.getState().params === before) {
    return refusal(null, 'The designer did not take the changes. Nothing changed.');
  }
  Pockets.forgetPocketIds(call.id);
  // The card's decisions stand: the bins resize and unlink as its plan says.
  const moved = planned.plan.collab
    ? { resized: 0, unlinked: 0 }
    : resizeLinked(mutations, sizeOf(prepared.params), planned.resize, planned.unlink);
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
  return { outcome: 'applied', created: false, ...moved, ...counts, ...checks };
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
  undo(callId: string): void {
    const record = undos.get(callId);
    if (record === undefined || !designOwner.canUndo(callId)) return;
    useDesignerStore.getState().undo();
    // The linked bins resized in the same Apply, so they go back with it.
    if (record.layoutStep !== null) useHistoryStore.getState().undo();
  },
};

registerChangeOwner('design', designOwner);
