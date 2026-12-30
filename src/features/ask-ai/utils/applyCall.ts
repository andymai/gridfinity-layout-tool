import type { PreparedCall } from '@/agent/client/session';
import type { ProposeDesignChangesData } from '@/agent/contract';
import type { OpenCopySettingsData } from '@/agent/contract/openCopySettings';
import type { OpenExportData } from '@/agent/contract/openExport';
import { useHistoryStore } from '@/core/cqrs/undo/historyStore';
import type { HistoryEntry } from '@/core/cqrs/undo/historyStore';
import type { TFunction } from '@/i18n';
import type { Mutations } from '@/shared/contexts';
import type { AskAiAdapter } from '../adapter';
import { useAskAiDecisions } from '../store/askAiDecisions';
import type { Decision } from '../store/askAiDecisions';
import { useAskAiPrefs } from '../store/askAiPrefs';
import { applyAppearanceCall } from './appearanceCalls';
import type { sendReport } from './askAiChat';
import type { AskAiMode } from './askAiMode';
import { applyBaseplateCall } from './baseplateCalls';
import { applyBinDesignsCall } from './binDesignCalls';
import { applyChange, openLayout } from './browserCalls';
import type { ChangeCallData } from './browserCalls';
import { cardKindOf } from './cardKinds';
import { previewChanges } from './changePreview';
import { decisionRows } from './decisionRows';
import { applyDeleteCall, deleteDecision } from './deleteCalls';
import { applyManageCall, isMadeUnshown, manageUndoes } from '@/features/ask-ai/utils/manageCalls';
import type { ManageActions } from '@/features/ask-ai/utils/manageCalls';
import { applyRenameCall, renameDecision } from './renameCalls';
import { applyReportCall, reportData } from './reportCalls';
import { declinedDecision } from '@/features/ask-ai/utils/requestCard';

/** What a change takes from the app at Apply. */
export interface ApplyContext {
  readonly adapter: AskAiAdapter | null;
  readonly mutations: Mutations;
  readonly t: TFunction;
  readonly locale: string;
  readonly signal: AbortSignal;
  readonly openTool?: (tool: AskAiMode) => Promise<unknown>;
  readonly sendReport: typeof sendReport;
  /** Read at Apply: the switcher is new in each render, and the chat's bridge outlives the render that set it. */
  readonly layouts: () => ManageActions['layouts'];
}

/** Starts before an apply. The result gives the undo step that the apply made, if it made one. */
function watchUndoStep(): () => HistoryEntry | undefined {
  const before = useHistoryStore.getState().past.at(-1);
  return () => {
    const newest = useHistoryStore.getState().past.at(-1);
    return newest?.step === before?.step ? undefined : newest;
  };
}

/**
 * The code of the tool, once its `ready` resolved. Not async itself: the caller
 * writes in the tick of this check, so no stop can come between the two.
 */
function readyTool({ adapter, signal }: ApplyContext): AskAiAdapter | null {
  signal.throwIfAborted();
  return adapter?.loaded?.() ?? adapter;
}

/** Without a step, the row has no Undo through the history of the layout. */
function recordApplied(
  call: PreparedCall,
  decision: Omit<Decision, 'outcome'>,
  step?: HistoryEntry
): void {
  useAskAiPrefs.getState().markApplied();
  useAskAiDecisions.getState().record(call.id, { outcome: 'applied', ...decision }, step);
}

async function applyDesign(call: PreparedCall, context: ApplyContext): Promise<unknown> {
  const { adapter, mutations, t, signal } = context;
  await adapter?.ready?.();
  const tool = readyTool(context);
  if (tool?.applyChange === undefined) throw new Error('The bin designer is not open.');
  const rows = decisionRows(call, t);
  const result = (await tool.applyChange(call, mutations, signal)) as ProposeDesignChangesData;
  if (result.outcome !== 'applied') return result;
  recordApplied(call, {
    summary: call.title,
    tool: 'design',
    created: result.created,
    ...(rows ? { rows } : {}),
  });
  // Before the wait, so the Applied row and its Undo show while the result waits for the build.
  const build = await tool.appliedBuild?.(call, signal);
  return build === undefined ? result : { ...result, build };
}

/** An export or a copy of settings only opens its window, so its row does not count as a first Apply. */
async function applyOpenWindow(call: PreparedCall, context: ApplyContext): Promise<unknown> {
  const { adapter, mutations, signal } = context;
  await adapter?.ready?.();
  const tool = readyTool(context);
  if (tool?.applyChange === undefined) throw new Error('The bin designer is not open.');
  const result = (await tool.applyChange(call, mutations, signal)) as
    | OpenExportData
    | OpenCopySettingsData;
  if (result.outcome === 'opened') {
    useAskAiDecisions
      .getState()
      .record(call.id, { outcome: 'applied', summary: call.title, tool: 'export' });
  }
  return result;
}

function applyAppearance(call: PreparedCall): unknown {
  const result = applyAppearanceCall(call);
  if (result.outcome === 'applied') {
    recordApplied(call, { summary: call.title, tool: 'appearance' });
  }
  return result;
}

async function applyRename(
  call: PreparedCall,
  { mutations, t, signal }: ApplyContext
): Promise<unknown> {
  const result = await applyRenameCall(call, mutations, signal);
  if (result.outcome === 'applied') {
    recordApplied(call, { ...renameDecision(call.title, result, t), tool: 'rename' });
  }
  return result;
}

async function applyDelete(call: PreparedCall, { t, signal }: ApplyContext): Promise<unknown> {
  const result = await applyDeleteCall(call, signal);
  if (result.outcome === 'applied') {
    recordApplied(call, { ...deleteDecision(call.title, result, t), tool: 'delete' });
  }
  return result;
}

async function applyManage(
  call: PreparedCall,
  { mutations, signal, openTool, layouts }: ApplyContext
): Promise<unknown> {
  const madeStep = watchUndoStep();
  const result = await applyManageCall(
    call,
    { layouts: layouts(), mutations, showLayouts: async () => openTool?.('layout') },
    signal
  );
  if (result.outcome === 'applied') {
    const undoes = manageUndoes(call);
    recordApplied(
      call,
      {
        summary: call.title,
        ...(result.created === true ? { created: true } : {}),
        ...(undoes ? {} : { tool: 'items' as const }),
      },
      undoes ? madeStep() : undefined
    );
  }
  return result;
}

async function applyBinDesigns(
  call: PreparedCall,
  { mutations, t, signal }: ApplyContext
): Promise<unknown> {
  const madeStep = watchUndoStep();
  // The designs that no bin took go after the links, and the reader can edit meanwhile.
  let step: HistoryEntry | undefined;
  const result = await applyBinDesignsCall(call, mutations, t, signal, () => {
    step = madeStep();
  });
  if (result.outcome === 'applied') recordApplied(call, { summary: call.title }, step);
  return result;
}

async function applyReport(
  call: PreparedCall,
  { signal, sendReport: send }: ApplyContext
): Promise<unknown> {
  const result = await applyReportCall(call, (id, report) => send(id, report, signal));
  useAskAiDecisions.getState().record(call.id, {
    outcome: result.outcome === 'sent' ? 'applied' : 'declined',
    summary: reportData(call)?.text ?? call.title,
    tool: 'report',
    ...(result.outcome === 'unconfirmed' ? { unconfirmed: true } : {}),
  });
  return result;
}

async function applyBaseplate(call: PreparedCall, context: ApplyContext): Promise<unknown> {
  const { adapter, mutations, t } = context;
  await adapter?.ready?.();
  const tool = readyTool(context);
  const rows = decisionRows(call, t);
  const madeStep = watchUndoStep();
  const result = await applyBaseplateCall(call, mutations, tool?.checkChange);
  if (result.outcome === 'applied') {
    recordApplied(call, { summary: call.title, ...(rows ? { rows } : {}) }, madeStep());
  }
  return result;
}

async function applyLayout(
  call: PreparedCall,
  { adapter, mutations, t, locale }: ApplyContext
): Promise<unknown> {
  // The map of the layout after the set, taken before it applies, for the row that stays.
  const preview = previewChanges(
    openLayout(),
    (call.data as ChangeCallData | null)?.input,
    t,
    locale
  );
  // Before the write: ghosts that saw the applied layout would run the set on it again.
  adapter?.clearPreview?.();
  const madeStep = watchUndoStep();
  const result = await applyChange(call, mutations);
  if (result.outcome === 'applied') {
    recordApplied(
      call,
      {
        summary: call.title,
        ...(preview.kind === 'preview' ? { grid: preview.grid, bins: preview.bins } : {}),
      },
      madeStep()
    );
  }
  return result;
}

function wroteNothing(result: unknown): boolean {
  const { outcome, made } = (result ?? {}) as { outcome?: unknown; made?: readonly unknown[] };
  return outcome === 'refused' && (made?.length ?? 0) === 0 && !isMadeUnshown(result);
}

/** Applies a change that the reader approved, and leaves its row. Resolves with the data for the model. */
export async function applyCall(call: PreparedCall, context: ApplyContext): Promise<unknown> {
  const result = await applyKind(call, context);
  if (!context.signal.aborted && cardKindOf(call) !== 'report' && wroteNothing(result)) {
    useAskAiDecisions.getState().record(call.id, declinedDecision(call));
  }
  return result;
}

async function applyKind(call: PreparedCall, context: ApplyContext): Promise<unknown> {
  switch (cardKindOf(call)) {
    case 'layout':
      return applyLayout(call, context);
    case 'baseplate':
      return applyBaseplate(call, context);
    case 'design':
      return applyDesign(call, context);
    case 'appearance':
      return applyAppearance(call);
    case 'rename':
      return applyRename(call, context);
    case 'items':
      return applyManage(call, context);
    case 'delete':
      return applyDelete(call, context);
    case 'binDesigns':
      return applyBinDesigns(call, context);
    case 'report':
      return applyReport(call, context);
    case 'export':
    case 'copySettings':
      return applyOpenWindow(call, context);
  }
}
