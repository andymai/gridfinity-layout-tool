import type { BrowserCall, PreparedCall } from '@/agent/client/session';
import type { ProposeBaseplateChangesData } from '@/agent/contract';
import { prepareBaseplateChanges } from '@/agent/reader/baseplateChanges';
import type { SettingDiff } from '@/agent/reader/baseplateChanges';
import { DEFAULT_BASEPLATE_PARAMS } from '@/core/baseplateDefaults';
import { isRealLayoutId } from '@/core/constants';
import { useLayoutStore } from '@/core/store';
import type { Layout, StoredBaseplateParams } from '@/core/types';
import type { Mutations } from '@/shared/contexts';

/** What a baseplate change carries to the card and to Apply. */
export interface BaseplateCallData {
  readonly tool: 'baseplate';
  /** The model's own input, which Apply runs again on the settings as they are then. */
  readonly input: unknown;
  readonly layoutId: string | null;
  readonly changes: readonly SettingDiff[];
  /** The settings after the changes, which the baseplate page previews. */
  readonly params: StoredBaseplateParams | null;
}

export const isBaseplateCall = (call: PreparedCall): boolean =>
  (call.data as { tool?: unknown } | null)?.tool === 'baseplate';

function ownLayout(): { id: string; layout: Layout } | null {
  const { activeLayoutId, layout } = useLayoutStore.getState();
  return isRealLayoutId(activeLayoutId) ? { id: activeLayoutId, layout } : null;
}

const settingsOf = (layout: Layout): StoredBaseplateParams =>
  layout.baseplateParams ?? DEFAULT_BASEPLATE_PARAMS;

const summaryOf = (input: unknown): string => {
  const summary = (input as { summary?: unknown } | null)?.summary;
  return typeof summary === 'string' ? summary : '';
};

const refusal = (reason: string): ProposeBaseplateChangesData => ({
  outcome: 'refused',
  path: null,
  reason,
});

export const SEVERAL_BASEPLATE_SETS = refusal(
  'The app takes one set of baseplate changes at a time. Put every change in one call.'
);

/** Runs proposed baseplate changes on the open layout's settings, for the card. */
export function prepareBaseplateCall(call: BrowserCall): PreparedCall {
  const open = ownLayout();
  const empty: BaseplateCallData = {
    tool: 'baseplate',
    input: call.input,
    layoutId: open?.id ?? null,
    changes: [],
    params: null,
  };
  const base = {
    id: call.id,
    kind: 'change' as const,
    title: summaryOf(call.input),
    preview: null,
    data: empty,
  };
  if (open === null) return { ...base, unavailable: true };
  const prepared = prepareBaseplateChanges(settingsOf(open.layout), call.input, open.layout.drawer);
  if (prepared.kind === 'invalid') {
    return { ...base, unavailable: false, settled: refusal('The changes do not fit the tool.') };
  }
  // The app refused the changes, so the reader has nothing to decide: they go back at once.
  if (prepared.kind === 'refused') return { ...base, unavailable: false, settled: prepared.data };
  const data: BaseplateCallData = { ...empty, changes: prepared.changes, params: prepared.params };
  return { ...base, data, unavailable: false };
}

const OTHER_LAYOUT = 'Nothing changed: the reader opened another layout before applying.';

/**
 * The changes run again on the open layout's settings as they are now, for a
 * preview or for the card, so an edit since the card first showed is in them.
 * Null when another layout is open or the changes no longer prepare.
 */
export function currentBaseplateChange(call: PreparedCall) {
  const data = call.data as BaseplateCallData | null;
  const open = ownLayout();
  if (data === null || open === null || open.id !== data.layoutId) return null;
  return prepareBaseplateChanges(settingsOf(open.layout), data.input, open.layout.drawer);
}

/**
 * Applies baseplate changes that the reader approved, as one layout command
 * and one Undo step. The changes run again on the settings as they are now,
 * so an edit since the card showed cannot slip past the checks.
 */
export function applyBaseplateCall(
  call: PreparedCall,
  mutations: Mutations
): Promise<ProposeBaseplateChangesData> {
  const data = call.data as BaseplateCallData;
  const open = ownLayout();
  if (open === null) return Promise.reject(new Error('No layout of the reader is open.'));
  if (open.id !== data.layoutId) return Promise.resolve(refusal(OTHER_LAYOUT));
  const prepared = prepareBaseplateChanges(settingsOf(open.layout), data.input, open.layout.drawer);
  if (prepared.kind === 'refused') return Promise.resolve(prepared.data);
  if (prepared.kind === 'invalid')
    return Promise.resolve(refusal('The changes do not fit the tool.'));
  const before = useLayoutStore.getState().layout;
  mutations.setBaseplateParams(prepared.params);
  if (useLayoutStore.getState().layout === before) {
    return Promise.resolve(refusal('The app did not take the changes. Nothing changed.'));
  }
  return Promise.resolve({ outcome: 'applied' });
}
