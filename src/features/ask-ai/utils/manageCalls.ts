import type { BrowserCall, PreparedCall } from '@/agent/client/session';
import { MANAGED_NAME_MAX } from '@/agent/contract';
import type { ManageItemData } from '@/agent/contract';
import { prepareManageItem } from '@/agent/reader/manageItem';
import type { ManagedItems, PlannedItem } from '@/agent/reader/manageItem';
import { DEFAULT_LAYOUT_NAME, SHARED_PREVIEW_ID, isRealLayoutId } from '@/core/constants';
import { layoutCopyName } from '@/core/layoutNames';
import { getUserMessage, isErr, isOk } from '@/core/result';
import type { AppError } from '@/core/result';
import { getDesignStorePort } from '@/core/storage/designStorePort';
import { useLayoutStore, useLibraryStore } from '@/core/store';
import { isPlanPreview, useSharedPreviewStore } from '@/core/store/sharedPreview';
import { layoutId } from '@/core/types';
import type { Layout } from '@/core/types';
import type { TFunction } from '@/i18n';
import type { Mutations } from '@/shared/contexts';
import { isBaseplatePath } from '@/shared/hooks/useBaseplateRouting';
import { isDesignerPath } from '@/shared/hooks/useDesignerRouting';
import { currentLayoutName } from '@/shared/hooks/renameLayout';
import type { useLayoutSwitcher } from '@/shared/hooks/useLayoutSwitcher';
import { PREVIEW_KEPT, withEditsDropped } from '@/shared/utils/previewEdits';
import { sameJson } from '@/shared/utils/stableJson';
import { loadItemManager } from '../adapter';
import { reportChangeError, reportUnread } from '@/features/ask-ai/utils/changeErrors';
import type { ChangeErrorSource } from '@/features/ask-ai/utils/changeErrors';
import { asksDelete, prepareDeleteCall } from './deleteCalls';

export interface ManageCallData {
  readonly tool: 'items';
  readonly input: unknown;
  readonly plan: PlannedItem | null;
  /** The name that the new item gets, which Apply writes as the card shows it. */
  readonly newName: string | null;
  /** Another layout uses the baseplate, so the open layout takes a copy of its own. */
  readonly shared: boolean;
  /** The bins that the baseplate moves to the stash. */
  readonly stashed: number;
  /** The open plan or shared layout that Apply closes. All of them share one layout id. */
  readonly closing: object | null;
}

export const manageData = (call: PreparedCall): ManageCallData | null => {
  const data = call.data as { tool?: unknown } | null;
  return data?.tool === 'items' ? (call.data as ManageCallData) : null;
};

export const isManageCall = (call: PreparedCall): boolean => manageData(call) !== null;

/** Only the change of a baseplate is a step of the layout's history. */
export const manageUndoes = (call: PreparedCall): boolean => {
  const plan = manageData(call)?.plan;
  return plan?.action === 'open' && plan.kind === 'baseplate';
};

const readItems = (input: unknown, source: ChangeErrorSource): Promise<ManagedItems | null> =>
  itemsFor(input, source).catch((error: unknown) => {
    reportChangeError(source, 'items', error);
    return null;
  });

async function itemsFor(input: unknown, source: ChangeErrorSource): Promise<ManagedItems | null> {
  const kind = (input as { kind?: unknown } | null)?.kind;
  const [designs, manager] = await Promise.all([
    kind === 'design' ? getDesignStorePort()?.listDesignSummaries({ thumbnails: false }) : null,
    kind === 'baseplate' ? loadItemManager() : null,
  ]);
  if (kind === 'design' && !designs) return null;
  if (designs && !isOk(designs)) {
    reportUnread(source, 'items', designs.error);
    return null;
  }
  if (kind === 'baseplate' && manager === null) return null;
  const { activeLayoutId, layout } = useLayoutStore.getState();
  const saved = isRealLayoutId(activeLayoutId) && !isPlanPreview(activeLayoutId);
  const shownDesign = isDesignerPath()
    ? new URLSearchParams(window.location.search).get('id')
    : null;
  const shownLayout = saved && !isDesignerPath() && !isBaseplatePath() ? activeLayoutId : null;
  return {
    layouts: useLibraryStore
      .getState()
      .library.entries.map(({ id, name }) => ({ id, name: currentLayoutName(id) ?? name })),
    designs:
      designs && isOk(designs)
        ? designs.value.map(({ id, name, kind: of = 'bin' }) => ({
            id,
            name,
            ...(of === 'bin' ? {} : { notBin: true as const }),
          }))
        : [],
    baseplates: manager?.baseplates() ?? [],
    layout: saved
      ? { id: activeLayoutId, name: layout.name, baseplateId: layout.activeBaseplateId ?? null }
      : null,
    unsaved: activeLayoutId === SHARED_PREVIEW_ID || isPlanPreview(activeLayoutId),
    onScreen:
      shownDesign !== null
        ? { kind: 'design', id: shownDesign }
        : shownLayout !== null
          ? { kind: 'layout', id: shownLayout }
          : null,
  };
}

function newNameOf({ action, kind, from, name }: PlannedItem): string | null {
  if (action === 'open') return null;
  if (name !== null) return name;
  if (from === null) return DEFAULT_LAYOUT_NAME;
  return kind === 'layout'
    ? layoutCopyName(from)
    : `Copy of ${from}`.slice(0, MANAGED_NAME_MAX[kind]);
}

function titleOf(
  { action, kind, from }: PlannedItem,
  newName: string | null,
  t: TFunction
): string {
  const name = from ?? newName ?? '';
  if (action === 'new') return t('askAi.items.newTitle', { name });
  if (action === 'duplicate') return t('askAi.items.copyTitle', { name });
  return kind === 'baseplate'
    ? t('askAi.items.plateTitle', { name })
    : t('askAi.items.openTitle', { name });
}

async function baseplateUse(
  plan: PlannedItem
): Promise<{ readonly shared: boolean; readonly stashed: number } | null> {
  if (plan.layout === undefined || plan.id === null) return { shared: false, stashed: 0 };
  return (await loadItemManager())?.baseplateUse(plan.id) ?? null;
}

const closingOf = (plan: PlannedItem): object | null =>
  plan.closes === true ? useSharedPreviewStore.getState().sharedPreview : null;

export async function prepareManageCall(call: BrowserCall, t: TFunction): Promise<PreparedCall> {
  if (asksDelete(call.input)) return prepareDeleteCall(call, t);
  const data: ManageCallData = {
    tool: 'items',
    input: call.input,
    plan: null,
    newName: null,
    shared: false,
    stashed: 0,
    closing: null,
  };
  const base = {
    id: call.id,
    kind: 'change' as const,
    title: t('askAi.change.title'),
    preview: null,
    data,
    unavailable: false,
  };
  const items = await readItems(call.input, 'ask_ai_prepare_change');
  if (items === null) return { ...base, unavailable: true };
  const prepared = prepareManageItem(items, call.input);
  if (prepared.kind === 'refused') return { ...base, settled: prepared.data };
  const { plan } = prepared;
  const use = await baseplateUse(plan);
  if (use === null) return { ...base, unavailable: true };
  const newName = newNameOf(plan);
  return {
    ...base,
    title: titleOf(plan, newName, t),
    data: { ...data, ...use, plan, newName, closing: closingOf(plan) },
  };
}

export interface ManageActions {
  readonly layouts: Pick<
    ReturnType<typeof useLayoutSwitcher>,
    'switchLayout' | 'createNewLayout' | 'duplicateLayout' | 'saveCurrentLayout'
  >;
  readonly mutations: Pick<Mutations, 'setActiveBaseplate'>;
  /** Puts the layout editor on screen. */
  readonly showLayouts: () => Promise<unknown>;
}

const refused = (reason: string): ManageItemData => ({
  outcome: 'refused',
  reason: reason.slice(0, 400),
});
const KEPT =
  'The reader kept the open layout, because it has changes that are not saved on this device.';
const failed = (error: AppError): ManageItemData =>
  refused(`${error === PREVIEW_KEPT ? KEPT : getUserMessage(error)} Nothing was made or opened.`);

const UNSAVED = refused(
  'The last edits to the open item did not save on this device, so the app left it open. Tell the reader to check the save status in the header.'
);
const MOVED = refused(
  'The saved item or the open layout changed since the card showed it, so nothing changed. Propose it again.'
);
const UNOPENED = refused(
  'The bin designer did not open the design. Read which design is open before you go on, and tell the reader to open it in Saved designs.'
);
const UNSHOWN = refused(
  'The app made the new layout, but the open layout stayed on screen, because it has changes that are not saved. Do not make it again. Tell the reader to open the new one in the layout list.'
);
export const isMadeUnshown = (result: unknown): boolean => result === UNSHOWN;
const DRAFT = refused(
  'The bin on screen has edits and is not a saved design, so leaving it would lose it. Tell the reader to save it first with Add to layout, then propose this again.'
);
// A call, so TypeScript reads the signal again after each wait.
const isStopped = (signal?: AbortSignal): boolean => signal?.aborted === true;
const STOPPED = refused('The reader stopped Apply before anything changed.');
const UNREAD = refused('The app could not read the saved items on this device.');

const clip = (name: string): string => name.slice(0, 200);

type Applied = Omit<Extract<ManageItemData, { outcome: 'applied' }>, 'outcome' | 'action' | 'kind'>;

async function applyLayout(
  plan: PlannedItem,
  newName: string,
  { layouts, showLayouts }: ManageActions,
  signal?: AbortSignal
): Promise<Applied | ManageItemData> {
  if (plan.action === 'duplicate' && plan.id !== null) {
    if (plan.id === useLayoutStore.getState().activeLayoutId) {
      if (isErr(await layouts.saveCurrentLayout())) return UNSAVED;
      if (isStopped(signal)) return STOPPED;
    }
    const copy = await layouts.duplicateLayout(layoutId(plan.id), newName);
    if (isErr(copy)) return failed(copy.error);
    return { id: copy.value, name: newName, from: plan.from ?? '', created: true };
  }
  const { activeLayoutId: open, layout: shown } = useLayoutStore.getState();
  // Opening a layout stops on a failed save by itself; starting one does not.
  if (plan.id === null && isRealLayoutId(open) && !isPlanPreview(open)) {
    if (isErr(await layouts.saveCurrentLayout())) return UNSAVED;
    if (useLayoutStore.getState().activeLayoutId !== open) return MOVED;
  }
  if (isDesignerPath()) {
    // The designer starts its last save as it closes, too late to stop on a failure.
    const { pathname } = window.location;
    const settled = await (await loadItemManager())?.settleDesign();
    if (settled === 'unsaved') return UNSAVED;
    if (settled === 'draft') return DRAFT;
    if (window.location.pathname !== pathname) return MOVED;
  }
  if (isStopped(signal)) return STOPPED;
  if (isDesignerPath() || isBaseplatePath()) await showLayouts();
  if (isStopped(signal)) return STOPPED;
  if (useLayoutStore.getState().activeLayoutId !== open) return MOVED;
  const show = () => showPlanned(plan, newName, layouts);
  // The card said that Apply closes it, so the switch need not ask again. An edit
  // made since then still asks.
  return plan.closes === true ? withEditsDropped(show, shown) : show();
}

async function showPlanned(
  plan: PlannedItem,
  newName: string,
  layouts: ManageActions['layouts']
): Promise<Applied | ManageItemData> {
  if (plan.id === null) {
    const known = new Set(useLibraryStore.getState().library.entries.map(({ id }) => id));
    const made = await layouts.createNewLayout(newName);
    if (isErr(made)) {
      // It is stored before it opens, and the list shows it when only the opening failed.
      const { entries } = useLibraryStore.getState().library;
      const isListed = entries.some(({ id, name }) => name === newName && !known.has(id));
      return isListed ? UNSHOWN : failed(made.error);
    }
    // A creation that already ran in the app answers this call with its own layout.
    const name = currentLayoutName(layoutId(made.value)) ?? newName;
    return { id: made.value, name: clip(name), created: true };
  }
  if (plan.id !== useLayoutStore.getState().activeLayoutId) {
    const opened = await layouts.switchLayout(layoutId(plan.id));
    if (isErr(opened)) return failed(opened.error);
  }
  return { id: plan.id, name: plan.from ?? '' };
}

async function applySaved(
  plan: PlannedItem,
  newName: string,
  mutations: ManageActions['mutations'],
  layout: Layout,
  signal?: AbortSignal
): Promise<Applied | ManageItemData> {
  const manager = await loadItemManager();
  if (manager === null || plan.id === null) return UNREAD;
  if (isStopped(signal)) return STOPPED;
  if (plan.action === 'duplicate') {
    const copy =
      plan.kind === 'design'
        ? await manager.duplicateDesign(plan.id, newName, signal)
        : await manager.duplicateBaseplate(plan.id, newName);
    if (isErr(copy)) return failed(copy.error);
    if (copy.value === null) return isStopped(signal) ? STOPPED : UNSAVED;
    return { id: copy.value.id, name: clip(copy.value.name), from: plan.from ?? '', created: true };
  }
  if (plan.kind === 'design') {
    const opened = await manager.openDesign(plan.id, signal);
    if (isErr(opened)) return failed(opened.error);
    if (opened.value === 'unsaved') return UNSAVED;
    if (opened.value === 'stopped') return STOPPED;
    if (opened.value === 'draft') return DRAFT;
    if (opened.value === 'left') return UNOPENED;
    return { id: plan.id, name: plan.from ?? '' };
  }
  if (useLayoutStore.getState().activeLayoutId !== plan.layout?.id) return MOVED;
  // The count of stashed bins on the card holds for this copy of the layout only.
  const stays = (): boolean => !isStopped(signal) && useLayoutStore.getState().layout === layout;
  const chosen = await manager.chooseBaseplate(plan.id, mutations, stays);
  if (isErr(chosen)) return failed(chosen.error);
  if (chosen.value === 'unsaved') return UNSAVED;
  if (chosen.value === null) return isStopped(signal) ? STOPPED : MOVED;
  return {
    id: chosen.value.id,
    name: clip(chosen.value.name),
    layout: clip(plan.layout.name),
  };
}

export async function applyManageCall(
  call: PreparedCall,
  actions: ManageActions,
  signal?: AbortSignal
): Promise<ManageItemData> {
  const data = manageData(call);
  const items = await readItems(data?.input, 'ask_ai_apply_change');
  if (data === null || data.plan === null || items === null) return UNREAD;
  const prepared = prepareManageItem(items, data.input);
  if (prepared.kind === 'refused') return prepared.data;
  if (!sameJson(prepared.plan, data.plan)) return MOVED;
  if (closingOf(prepared.plan) !== data.closing) return MOVED;
  const { layout } = useLayoutStore.getState();
  const use = await baseplateUse(prepared.plan);
  if (use?.shared !== data.shared || use.stashed !== data.stashed) return MOVED;
  if (isStopped(signal)) return STOPPED;
  const { plan } = prepared;
  const newName = data.newName ?? '';
  const applied =
    plan.kind === 'layout'
      ? await applyLayout(plan, newName, actions, signal)
      : await applySaved(plan, newName, actions.mutations, layout, signal);
  if ('outcome' in applied) return applied;
  return {
    outcome: 'applied',
    action: plan.action,
    kind: plan.kind,
    ...applied,
    name: clip(applied.name),
    ...(applied.from === undefined ? {} : { from: clip(applied.from) }),
    ...(data.stashed > 0 ? { stashed: data.stashed } : {}),
    ...(plan.notBin ? { notBin: true } : {}),
  };
}
