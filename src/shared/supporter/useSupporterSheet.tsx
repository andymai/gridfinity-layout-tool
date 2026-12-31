import { Suspense, useEffect, useRef, useState } from 'react';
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
  /** What `onSupporter` starts. Absent: nothing that the maker waits for. */
  readonly waits?: SupporterSheetProps['waits'];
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

/**
 * The Supporter sheet of a tool, which loads when it opens for the first time. `home` has the
 * focus after the sheet closed by itself, because the control that opened it goes away then.
 */
export function useSupporterSheet(
  tool: SupporterSheetProps['tool'],
  home: () => HTMLElement | null
): SupporterSheetNow {
  const t = useTranslation();
  const [ask, setAsk] = useState<SupportAsk | null>(null);
  const has = useSupporterNow('traces').until !== null;
  const close = (): void => setAsk(null);

  const arrived = useRef(false);
  /** What had the focus when the sheet closed, until `home` has it. */
  const left = useRef<Element | null>(null);
  const isOpen = ask !== null;
  useEffect(() => {
    if (!isOpen) return undefined;
    arrived.current = false;
    return () => {
      // The dialog gave the focus back before this, in an effect of its own.
      const { activeElement } = document;
      if (arrived.current || activeElement === document.body) left.current = activeElement;
    };
  }, [isOpen]);
  useEffect(() => {
    const place = left.current === null ? null : home();
    // What waited can take the place away for a moment when it starts.
    if (place === null) return;
    const free = [left.current, document.body].includes(document.activeElement);
    left.current = null;
    if (!free) return;
    if (place.tabIndex < 0) place.tabIndex = -1;
    place.focus({ preventScroll: true });
  });
  const sheet = ask !== null && (
    <Suspense fallback={null}>
      <SupporterSheet
        tool={tool}
        from={ask.from}
        waits={ask.waits}
        onClose={close}
        onSupporter={(here: boolean) => {
          arrived.current = true;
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
