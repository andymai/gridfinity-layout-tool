import { Suspense, useState } from 'react';
import type { ReactNode } from 'react';
import { useTranslation } from '@/i18n';
import type { SupporterSheetFrom } from '@/shared/analytics/posthog/events';
import { lazyWithRetry, namedExport } from '@/shared/utils/lazyWithRetry';
import type { SupporterSheetProps } from './components/SupporterSheet';
import { useSupporterNow } from './supporterStore';

const SupporterSheet = lazyWithRetry(() =>
  import('./components/SupporterSheet').then(namedExport('SupporterSheet'))
);

export interface SupportAsk {
  readonly from: SupporterSheetFrom;
  /** What the maker must know before what waits runs, such as where a photo goes. */
  readonly about?: string;
  /** What waits for the time. It runs with no second click after a payment from this sheet. */
  readonly onSupporter?: () => void;
}

export interface SupporterSheetNow {
  /** Null while it is closed. */
  readonly sheet: ReactNode;
  readonly open: (ask: SupportAsk) => void;
  /** The name of a control that opens it. */
  readonly label: string;
}

/** The Supporter sheet of a tool, which loads when it opens for the first time. */
export function useSupporterSheet(tool: SupporterSheetProps['tool']): SupporterSheetNow {
  const t = useTranslation();
  const [ask, setAsk] = useState<SupportAsk | null>(null);
  const has = useSupporterNow('traces').until !== null;
  const close = (): void => setAsk(null);
  const sheet = ask !== null && (
    <Suspense fallback={null}>
      <SupporterSheet
        tool={tool}
        from={ask.from}
        onClose={close}
        onSupporter={(here: boolean) => {
          close();
          if (here) ask.onSupporter?.();
        }}
      >
        {ask.about}
      </SupporterSheet>
    </Suspense>
  );
  const label = t(has ? 'supporter.sheet.titleMore' : 'supporter.sheet.title');
  return { sheet: sheet || null, open: setAsk, label };
}
