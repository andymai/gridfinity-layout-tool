import { Suspense, useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import type { SupporterSheetFrom } from '@/shared/analytics/posthog/events';
import { lazyWithRetry, namedExport } from '@/shared/utils/lazyWithRetry';
import type { SupporterSheetProps } from './components/SupporterSheet';
import { useSheetTitle } from './useSheetTitle';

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
 * focus after it when the control that opened it goes away, as it does when a payment arrives.
 */
export function useSupporterSheet(
  tool: SupporterSheetProps['tool'],
  home: () => HTMLElement | null
): SupporterSheetNow {
  const label = useSheetTitle();
  const [ask, setAsk] = useState<(SupportAsk & { readonly thanks?: true }) | null>(null);

  /** What had the focus when the sheet closed, until `home` or another control has it. */
  const left = useRef<Element | null>(null);
  const isOpen = ask !== null;
  useEffect(() => {
    if (!isOpen) return undefined;
    return () => {
      // The dialog gave the focus back before this, in an effect of its own.
      left.current = document.activeElement;
    };
  }, [isOpen]);
  useEffect(() => {
    const control = left.current;
    const { activeElement, body } = document;
    if (control === null || (control === activeElement && control !== body)) return;
    // The maker went on by themselves.
    if (activeElement !== body || (control !== body && control.isConnected)) {
      left.current = null;
      return;
    }
    const place = home();
    // What waited can take the place away for a moment when it starts.
    if (place === null) return;
    left.current = null;
    if (place.tabIndex < 0) place.tabIndex = -1;
    place.focus({ preventScroll: true });
  });
  const sheet = ask !== null && (
    <Suspense fallback={null}>
      <SupporterSheet
        tool={tool}
        from={ask.from}
        waits={ask.waits}
        onClose={() => setAsk(null)}
        onSupporter={(here: boolean) => {
          setAsk({ ...ask, thanks: true });
          if (here) ask.onSupporter?.();
        }}
      >
        {ask.about}
      </SupporterSheet>
    </Suspense>
  );
  // What started after the payment can be refused, and that must not end the thanks.
  const open = (next: SupportAsk): void => setAsk((now) => (now?.thanks ? now : next));
  return { sheet: sheet || null, open, label };
}
