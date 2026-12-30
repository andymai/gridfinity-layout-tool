import { useEffect, useSyncExternalStore } from 'react';
import { lastSent } from '@/agent/client/session';
import type { PreparedCall } from '@/agent/client/session';
import { useHistoryStore } from '@/core/cqrs/undo/historyStore';
import type { HistoryEntry } from '@/core/cqrs/undo/historyStore';
import { useSettingsStore } from '@/core/store/settings';
import type { AskAiAdapter } from '../adapter';
import { useCurrentLocale, useTranslation } from '@/i18n';
import { useMutations } from '@/shared/contexts';
import { useLatestRef } from '@/shared/hooks/useLatestRef';
import { useLayoutSwitcher } from '@/shared/hooks/useLayoutSwitcher';
import {
  chatSnapshot,
  photoGone,
  sendReport,
  setChatBridge,
  subscribeChat,
} from '../utils/askAiChat';
import type { ChatSnapshot } from '../utils/askAiChat';
import { callsAnswered, callsPrepared } from '../utils/changeOutcomes';
import { effortOfCall } from '../utils/effort';
import { offerUpdate } from '../utils/offerUpdate';
import { useAskAiDecisions } from '../store/askAiDecisions';
import { useAskAiPrefs } from '../store/askAiPrefs';
import { applyChange, openLayout, prepareCalls, toolToOpen } from '../utils/browserCalls';
import type { AskAiMode } from '../utils/askAiMode';
import { applyBaseplateCall, isBaseplateCall } from '../utils/baseplateCalls';
import { applyAppearanceCall, isAppearanceCall } from '../utils/appearanceCalls';
import { isDesignCall } from '../utils/designCalls';
import { applyRenameCall, isRenameCall, renameDecision } from '../utils/renameCalls';
import { applyDeleteCall, deleteDecision, isDeleteCall } from '../utils/deleteCalls';
import { applyManageCall, isManageCall, manageUndoes } from '../utils/manageCalls';
import { applyBinDesignsCall, isBinDesignsCall } from '../utils/binDesignCalls';
import { applyReportCall, isReportCall, reportData } from '../utils/reportCalls';
import { isExportCall } from '../utils/exportCalls';
import { isCopySettingsCall } from '../utils/copySettingsCalls';
import type { OpenExportData } from '@/agent/contract/openExport';
import type { OpenCopySettingsData } from '@/agent/contract/openCopySettings';
import type { ProposeDesignChangesData } from '@/agent/contract';
import { newestPhoto } from '../utils/askAiPhoto';
import type { ChangeCallData } from '../utils/browserCalls';
import { previewChanges } from '../utils/changePreview';
import { decisionRows } from '../utils/decisionRows';
import { passedElsewhere } from '../utils/passedTarget';

/** The chat as it is now. Each change gives a new snapshot. */
export function useAskAiChat(): ChatSnapshot {
  return useSyncExternalStore(subscribeChat, chatSnapshot);
}

/** Puts a tool on screen, and resolves with its adapter once the tool holds its work. Null when it cannot. */
export type OpenTool = (tool: AskAiMode) => Promise<AskAiAdapter | null>;

/** Starts before an apply. The result gives the undo step that the apply made, if it made one. */
function watchUndoStep(): () => HistoryEntry | undefined {
  const before = useHistoryStore.getState().past.at(-1);
  return () => {
    const newest = useHistoryStore.getState().past.at(-1);
    return newest?.step === before?.step ? undefined : newest;
  };
}

/**
 * Gives the chat what it needs from the app: the reader's language and
 * analytics switch, the stores for reads, and the mutations for Apply. A
 * request that arrives after the panel closes still finds the last bridge.
 */
export function useChatBridge(
  adapter: AskAiAdapter | null = null,
  mode?: AskAiMode,
  openTool?: OpenTool
): void {
  const t = useTranslation();
  const locale = useCurrentLocale();
  const mutations = useMutations();
  const layouts = useLatestRef(useLayoutSwitcher());
  // The hint with each question reads the tool's code, which may load apart.
  useEffect(() => {
    void adapter?.ready?.();
  }, [adapter]);
  useEffect(() => {
    setChatBridge({
      settings: () => ({
        analytics: useSettingsStore.getState().settings.analyticsEnabled,
        locale,
      }),
      onScreen: () => adapter?.onScreen?.(),
      prepareCalls: async (calls, signal) => {
        // A change shows and applies only in its own tool, so the app goes there
        // first, and that tool's own code prepares the card.
        const changed = toolToOpen(calls);
        const elsewhere = changed !== null && mode !== undefined && changed !== mode;
        const here = (elsewhere ? await openTool?.(changed).catch(() => null) : null) ?? adapter;
        // A read of the open design waits for the designer's code, which may load late,
        // and a read of the tool that the reader asked from waits for that tool's code.
        await Promise.all([here?.ready?.(), adapter?.ready?.()]);
        const tool = here?.loaded?.() ?? here;
        const prepared = await prepareCalls(calls, t, {
          // A read in the same request is of the tool that the reader asked from.
          openDesign: () =>
            adapter?.openDesign(lastSent(chatSnapshot().exchanges)?.askedAt) ?? null,
          prepareChange:
            tool?.prepareChange === undefined
              ? undefined
              : (call) => tool.prepareChange?.(call) ?? Promise.resolve(null),
          photo: () => {
            const { earlier, exchanges } = chatSnapshot();
            return newestPhoto([...earlier, ...exchanges]);
          },
          gone: photoGone,
          loadLayoutCheck: tool?.loadLayoutCheck?.bind(tool),
          checkBaseplate: tool?.checkChange,
          baseplateScreen: () => adapter?.baseplateScreen?.() ?? null,
          layoutScreen: () => adapter?.layoutScreen?.() ?? null,
          signal,
          seeLayout: adapter?.seeLayout?.bind(adapter),
        });
        if (!signal.aborted) {
          const { exchanges } = chatSnapshot();
          callsPrepared(calls, prepared, effortOfCall(exchanges, calls.at(0)?.id));
          if (prepared.some((call) => call.outdated === true)) offerUpdate(t);
        }
        return prepared;
      },
      apply: async (call: PreparedCall, signal: AbortSignal) => {
        if (isDesignCall(call)) {
          await adapter?.ready?.();
          signal.throwIfAborted();
          const tool = adapter?.loaded?.() ?? adapter;
          if (tool?.applyChange === undefined) throw new Error('The bin designer is not open.');
          const rows = decisionRows(call, t);
          const result = (await tool.applyChange(
            call,
            mutations,
            signal
          )) as ProposeDesignChangesData;
          if (result.outcome !== 'applied') return result;
          useAskAiPrefs.getState().markApplied();
          useAskAiDecisions.getState().record(call.id, {
            outcome: 'applied',
            summary: call.title,
            tool: 'design',
            created: result.created,
            ...(rows ? { rows } : {}),
          });
          // Before the wait, so the Applied row and its Undo show while the result waits for the build.
          const build = await tool.appliedBuild?.(call, signal);
          return build === undefined ? result : { ...result, build };
        }
        if (isExportCall(call) || isCopySettingsCall(call)) {
          await adapter?.ready?.();
          signal.throwIfAborted();
          const tool = adapter?.loaded?.() ?? adapter;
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
        if (isAppearanceCall(call)) {
          const result = applyAppearanceCall(call);
          if (result.outcome === 'applied') {
            useAskAiPrefs.getState().markApplied();
            useAskAiDecisions
              .getState()
              .record(call.id, { outcome: 'applied', summary: call.title, tool: 'appearance' });
          }
          return result;
        }
        if (isRenameCall(call)) {
          const result = await applyRenameCall(call, mutations, signal);
          if (result.outcome === 'applied') {
            useAskAiPrefs.getState().markApplied();
            useAskAiDecisions.getState().record(call.id, {
              outcome: 'applied',
              ...renameDecision(call.title, result, t),
              tool: 'rename',
            });
          }
          return result;
        }
        if (isDeleteCall(call)) {
          const result = await applyDeleteCall(call, signal);
          if (result.outcome === 'applied') {
            useAskAiPrefs.getState().markApplied();
            useAskAiDecisions.getState().record(call.id, {
              outcome: 'applied',
              ...deleteDecision(call.title, result, t),
              tool: 'delete',
            });
          }
          return result;
        }
        if (isManageCall(call)) {
          const madeStep = watchUndoStep();
          const result = await applyManageCall(
            call,
            {
              layouts: layouts.current,
              mutations,
              showLayouts: async () => openTool?.('layout'),
            },
            signal
          );
          if (result.outcome === 'applied') {
            useAskAiPrefs.getState().markApplied();
            const undoes = manageUndoes(call);
            useAskAiDecisions.getState().record(
              call.id,
              {
                outcome: 'applied',
                summary: call.title,
                ...(result.created === true ? { created: true } : {}),
                ...(undoes ? {} : { tool: 'items' as const }),
              },
              undoes ? madeStep() : undefined
            );
          }
          return result;
        }
        if (isBinDesignsCall(call)) {
          const madeStep = watchUndoStep();
          // The designs that no bin took go after the links, and the reader can edit meanwhile.
          let step: HistoryEntry | undefined;
          const result = await applyBinDesignsCall(call, mutations, t, signal, () => {
            step = madeStep();
          });
          if (result.outcome === 'applied') {
            useAskAiPrefs.getState().markApplied();
            useAskAiDecisions
              .getState()
              .record(call.id, { outcome: 'applied', summary: call.title }, step);
          }
          return result;
        }
        if (isReportCall(call)) {
          const result = await applyReportCall(call, (id, report) =>
            sendReport(id, report, signal)
          );
          useAskAiDecisions.getState().record(call.id, {
            outcome: result.outcome === 'sent' ? 'applied' : 'declined',
            summary: reportData(call)?.text ?? call.title,
            tool: 'report',
            ...(result.outcome === 'unconfirmed' ? { unconfirmed: true } : {}),
          });
          return result;
        }
        if (isBaseplateCall(call)) {
          await adapter?.ready?.();
          signal.throwIfAborted();
          const tool = adapter?.loaded?.() ?? adapter;
          const rows = decisionRows(call, t);
          const madeStep = watchUndoStep();
          const result = await applyBaseplateCall(call, mutations, tool?.checkChange);
          if (result.outcome === 'applied') {
            useAskAiPrefs.getState().markApplied();
            useAskAiDecisions
              .getState()
              .record(
                call.id,
                { outcome: 'applied', summary: call.title, ...(rows ? { rows } : {}) },
                madeStep()
              );
          }
          return result;
        }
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
          useAskAiPrefs.getState().markApplied();
          useAskAiDecisions.getState().record(
            call.id,
            {
              outcome: 'applied',
              summary: call.title,
              ...(preview.kind === 'preview' ? { grid: preview.grid, bins: preview.bins } : {}),
            },
            madeStep()
          );
        }
        return result;
      },
      answered: callsAnswered,
      stillFor: ({ data }) => passedElsewhere(data, mode ?? null) === null,
      declinedLabel: (call) =>
        isExportCall(call) || isCopySettingsCall(call)
          ? t('askAi.step.notOpened')
          : isReportCall(call)
            ? t('askAi.report.notSent')
            : call.kind === 'change'
              ? t('askAi.step.notApplied')
              : t('askAi.step.notShared'),
    });
  }, [t, locale, mutations, adapter, mode, openTool, layouts]);
}
