import { useState } from 'react';
import type { ReactNode } from 'react';
import { isWorking, lastSent } from '@/agent/client/exchange';
import type { Exchange, NoticeCode } from '@/agent/client/sessionTypes';
import type { SupporterSheetFrom } from '@/shared/analytics/posthog/events';
import { useSupporterSheet } from '@/shared/supporter/useSupporterSheet';
import { refreshAskAiStatus } from '../store/askAiStore';
import type { AskAiMode } from '../utils/askAiMode';
import { chatSnapshot } from '../utils/askAiChat';
import { noteAfterLimit } from '../utils/limitEvents';
import { useAllowance } from './useAllowance';

/** The way to Supporter time from the panel. */
export interface Support {
  /** The name of a control that opens it. */
  readonly label: string;
  /** `then` runs when the time arrives, before a refused question is asked again. */
  readonly open: (from: SupporterSheetFrom, then?: () => void) => void;
}

/** Supporter time takes a question that ended with one of these. */
const WAITS: ReadonlySet<NoticeCode | null> = new Set<NoticeCode>([
  'dailyLimit',
  'resting',
  'supportersOnly',
  'allowanceUsed',
  'allowanceOver',
]);

/** Where the sheet opens by itself after the question got no answer at all. */
const OPENS_FROM: Readonly<Partial<Record<NoticeCode, SupporterSheetFrom>>> = {
  dailyLimit: 'question',
  supportersOnly: 'deep',
};

/** The Supporter sheet of the panel. `support` is null while more time would not help. `home` has the focus after it. */
export function useSupport(
  tool: AskAiMode,
  last: Exchange | undefined,
  retry: (exchange: Exchange) => void,
  home: () => HTMLElement | null
): { readonly support: Support | null; readonly supporterSheet: ReactNode } {
  const { sheet, open: openSheet, label } = useSupporterSheet(tool, home);
  const { timeHelps } = useAllowance();

  const waiting = (): Exchange | undefined => {
    const sent = lastSent(chatSnapshot().exchanges);
    return sent && WAITS.has(sent.notice) ? sent : undefined;
  };
  const show = (from: SupporterSheetFrom, then?: () => void): void =>
    openSheet({
      from,
      waits: waiting() && 'question',
      onSupporter: () => {
        then?.();
        // The panel then shows the level that the question can have now.
        void refreshAskAiStatus().then(() => {
          const refused = waiting();
          if (refused) retry(refused);
        });
      },
    });

  const [sending, setSending] = useState<number | null>(null);
  const working = last !== undefined && isWorking(last) ? last.id : null;
  if (working !== sending) {
    setSending(working);
    const ended = last !== undefined && last.id === sending ? last.notice : null;
    const from = ended === null ? undefined : OPENS_FROM[ended];
    if (from !== undefined && timeHelps) show(from);
  }

  const support: Support = {
    label,
    open: (from, then) => {
      noteAfterLimit('supporter');
      show(from, then);
    },
  };
  return { support: timeHelps ? support : null, supporterSheet: sheet };
}
