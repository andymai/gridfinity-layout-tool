import { useEffect } from 'react';
import { useToastStore } from '@/core/store/toast';
import { useTranslation } from '@/i18n';
import { useLatestRef } from '@/shared/hooks/useLatestRef';
import { useApplyReport } from '../store/applyReport';
import { useAskAiDecisions } from '../store/askAiDecisions';
import type { AskAiMode } from '../utils/askAiMode';
import { useChangeUndo } from './useChangeUndo';

const KEY = 'ask-ai-apply';
const SHOWN_MS = 10_000;

const over = (): void => useApplyReport.setState({ report: null });

/**
 * Says what became of an Apply while the panel is closed, with the Undo of the
 * row that it leaves in the chat. The message goes when that Undo does.
 */
export function useApplyMessage(mode: AskAiMode, panelOpen: boolean): void {
  const t = useTranslation();
  const report = useApplyReport((s) => s.report);
  const callId = report?.callId ?? '';
  const decision = useAskAiDecisions((s) => s.decisions[callId]);
  const { onTop, undo } = useChangeUndo(callId, decision, mode);
  const latest = useLatestRef({ undo, label: t('common.undo') });
  const ended = report !== null && (panelOpen || (report.undoes && !onTop));

  useEffect(() => {
    if (ended) over();
  }, [ended]);

  useEffect(() => {
    if (report === null || ended) return;
    const { undo: offered, label } = latest.current;
    useToastStore.getState().addToast({
      message: report.message,
      type: report.type,
      duration: SHOWN_MS,
      key: KEY,
      ...(offered && report.undoes
        ? { action: { label, onClick: () => latest.current.undo?.() } }
        : {}),
    });
    const stop = useToastStore.subscribe(({ toasts }) => {
      if (!toasts.some(({ key }) => key === KEY)) over();
    });
    return () => {
      stop();
      const { toasts, removeToast } = useToastStore.getState();
      for (const { id, key } of toasts) if (key === KEY) removeToast(id);
    };
  }, [report, ended, latest]);
}
