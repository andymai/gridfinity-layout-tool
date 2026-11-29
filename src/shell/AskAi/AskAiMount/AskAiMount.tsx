import { Suspense, useCallback, useEffect, useMemo, useSyncExternalStore } from 'react';
import { BREAKPOINTS } from '@/core/constants';
import { useAskAiStore } from '@/features/ask-ai/store/askAiStore';
import { Dialog } from '@/design-system';
import { getEnglishTranslation, useTranslation } from '@/i18n';
import { jumpToHelpTarget } from '@/shared/help/helpJumpDispatcher';
import { PanelErrorBoundary } from '@/shared/components/PanelErrorBoundary';
import { lazyWithRetry, namedExport } from '@/shared/utils/lazyWithRetry';
import { TabletPanelOverlay } from '@/shell/Tablet/TabletPanelOverlay';
import { findLabelTarget, layoutLabelTargets } from '../labelTargets';

const AskAiPanel = lazyWithRetry(() =>
  import('@/features/ask-ai/components/AskAiPanel').then(namedExport('AskAiPanel'))
);

// Both sidebars and the dock take 936 px: below this, the dock leaves the grid too little room.
const DOCK_QUERY = `(min-width: ${BREAKPOINTS.XL}px)`;

function onDockChange(changed: () => void): () => void {
  const query = window.matchMedia(DOCK_QUERY);
  query.addEventListener('change', changed);
  return () => query.removeEventListener('change', changed);
}

const dockFits = (): boolean => window.matchMedia(DOCK_QUERY).matches;

export interface AskAiMountProps {
  readonly variant: 'desktop' | 'tablet' | 'phone';
  /** Tablet: the left panel holds the controls that a label shows. */
  readonly onShowSidebar?: () => void;
  /** Tablet: Ask AI and the inspector share the right edge. */
  readonly onOpen?: () => void;
}

/**
 * Ask AI in the layout editor: a column beside the editor on a wide desktop,
 * an overlay on a narrower desktop or a tablet, and a sheet on a phone. A
 * label in an answer shows its control where the sidebar is on screen; a
 * phone has no sidebar.
 */
export function AskAiMount({ variant, onShowSidebar, onOpen }: AskAiMountProps) {
  const t = useTranslation();
  const open = useAskAiStore((s) => s.open);
  const setOpen = useAskAiStore((s) => s.setOpen);
  const close = useCallback(() => setOpen(false), [setOpen]);
  const wide = useSyncExternalStore(onDockChange, dockFits, () => true);
  const docked = variant === 'desktop' && wide;

  useEffect(() => {
    if (open) onOpen?.();
  }, [open, onOpen]);

  const findControl = useMemo(() => {
    if (variant === 'phone') return undefined;
    const targets = layoutLabelTargets();
    return (label: string): (() => void) | null => {
      const target = findLabelTarget(label, targets, (key) => [t(key), getEnglishTranslation(key)]);
      return target ? () => void jumpToHelpTarget(target) : null;
    };
  }, [variant, t]);

  const onLeave = useCallback(
    (to: 'control' | 'plan') => {
      if (docked) return;
      close();
      if (to === 'control' && variant === 'tablet') onShowSidebar?.();
    },
    [docked, variant, close, onShowSidebar]
  );

  const panel = (kind: 'docked' | 'overlay' | 'sheet') => (
    <PanelErrorBoundary panelName="Ask AI">
      <Suspense fallback={null}>
        <AskAiPanel variant={kind} onClose={close} findControl={findControl} onLeave={onLeave} />
      </Suspense>
    </PanelErrorBoundary>
  );

  if (docked) return open ? panel('docked') : null;
  if (variant !== 'phone') {
    return (
      <TabletPanelOverlay isOpen={open} onClose={close} side="right">
        {open && panel('overlay')}
      </TabletPanelOverlay>
    );
  }
  return (
    <Dialog.Root
      open={open}
      onClose={close}
      fullScreen="mobile"
      mobilePresentation="sheet"
      aria-label={t('askAi.title')}
    >
      <Dialog.Header title={t('askAi.title')} closeAriaLabel={t('askAi.close')} />
      <Dialog.Body padding="none" className="flex min-h-0 flex-1 flex-col">
        {open && panel('sheet')}
      </Dialog.Body>
    </Dialog.Root>
  );
}
