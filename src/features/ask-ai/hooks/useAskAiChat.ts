import { useEffect, useLayoutEffect, useSyncExternalStore } from 'react';
import { isDecided } from '@/agent/client/exchange';
import { lastSent } from '@/agent/client/session';
import { useSettingsStore } from '@/core/store/settings';
import type { AskAiAdapter } from '../adapter';
import { reportApply } from '../store/applyReport';
import { useAskAiDecisions } from '@/features/ask-ai/store/askAiDecisions';
import { useCurrentLocale, useTranslation } from '@/i18n';
import { useMutations } from '@/shared/contexts';
import { useLatestRef } from '@/shared/hooks/useLatestRef';
import { useLayoutSwitcher } from '@/shared/hooks/useLayoutSwitcher';
import { applyCall } from '../utils/applyCall';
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
import { prepareCalls, toolToOpen } from '../utils/browserCalls';
import type { AskAiMode } from '../utils/askAiMode';
import { CARD_KINDS, cardKindOf } from '../utils/cardKinds';
import { newestPhoto } from '../utils/askAiPhoto';
import { passedElsewhere } from '../utils/passedTarget';

/** The chat as it is now. Each change gives a new snapshot. */
export function useAskAiChat(): ChatSnapshot {
  return useSyncExternalStore(subscribeChat, chatSnapshot);
}

/** Puts a tool on screen, and resolves with its adapter once the tool holds its work. Null when it cannot. */
export type OpenTool = (tool: AskAiMode) => Promise<AskAiAdapter | null>;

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
  useLayoutEffect(() => {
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
        const opened = elsewhere ? await openTool?.(changed).catch(() => null) : null;
        const here = opened ?? adapter;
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
          inDesigner: (opened ? changed : mode) === 'designer',
          photo: () => {
            const { earlier, exchanges } = chatSnapshot();
            return newestPhoto([...earlier, ...exchanges]);
          },
          gone: photoGone,
          loadLayoutCheck: tool?.loadLayoutCheck?.bind(tool),
          checkBaseplate: tool?.checkChange,
          baseplateScreen: () =>
            adapter?.baseplateScreen?.(lastSent(chatSnapshot().exchanges)?.askedAt) ?? null,
          layoutScreen: () => adapter?.layoutScreen?.() ?? null,
          signal,
          seeLayout: adapter?.seeLayout?.bind(adapter),
        });
        if (!signal.aborted) {
          const { exchanges } = chatSnapshot();
          callsPrepared(calls, prepared, effortOfCall(exchanges, calls.at(0)?.id));
          for (const call of prepared) {
            const isOnCard = call.kind === 'change' && !call.unavailable && !isDecided(call);
            if (isOnCard && cardKindOf(call) !== 'report') {
              useAskAiDecisions.getState().forgetDeclined(call.id);
            }
          }
          if (prepared.some((call) => call.outdated === true)) offerUpdate(t);
        }
        return prepared;
      },
      apply: async (call, signal) => {
        let result: unknown = null;
        try {
          result = await applyCall(call, {
            adapter,
            mutations,
            t,
            locale,
            signal,
            openTool,
            sendReport,
            layouts: () => layouts.current,
          });
          return result;
        } finally {
          if (!signal.aborted) reportApply(call, result, t);
        }
      },
      answered: callsAnswered,
      stillFor: ({ data }) => passedElsewhere(data, mode ?? null) === null,
      declinedLabel: (call) =>
        t(
          call.kind === 'change'
            ? CARD_KINDS[cardKindOf(call)].declinedLabel
            : 'askAi.step.notShared'
        ),
    });
  }, [t, locale, mutations, adapter, mode, openTool, layouts]);
}
