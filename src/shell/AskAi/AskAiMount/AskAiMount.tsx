import {
  Suspense,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';
import { BREAKPOINTS } from '@/core/constants';
import { useAskAiStore } from '@/features/ask-ai/store/askAiStore';
import { Dialog } from '@/design-system';
import { getEnglishTranslation, useTranslation } from '@/i18n';
import { changeLinkFromURL } from '@/shared/changes/changeLinkFragment';
import { jumpToHelpTarget } from '@/shared/help/helpJumpDispatcher';
import { PanelErrorBoundary } from '@/shared/components/PanelErrorBoundary';
import { lazyWithRetry, namedExport } from '@/shared/utils/lazyWithRetry';
import { TabletPanelOverlay } from '@/shell/Tablet/TabletPanelOverlay';
import { findLabelTarget, layoutLabelTargets } from '../labelTargets';

const AskAiPanel = lazyWithRetry(() =>
  import('@/features/ask-ai/components/AskAiPanel').then(namedExport('AskAiPanel'))
);
const AskAiChangesLink = lazyWithRetry(() =>
  import('@/features/ask-ai/components/AskAiChangesLink').then(namedExport('AskAiChangesLink'))
);

// Both sidebars and the dock take 936 px: below this, the dock leaves the grid too little room.
const DOCK_QUERY = `(min-width: ${BREAKPOINTS.XL}px)`;

function onDockChange(changed: () => void): () => void {
  const query = window.matchMedia(DOCK_QUERY);
  query.addEventListener('change', changed);
  return () => query.removeEventListener('change', changed);
}

const dockFits = (): boolean => window.matchMedia(DOCK_QUERY).matches;

const FOCUSABLE =
  'button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), a[href], [tabindex]:not([tabindex="-1"])';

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
  // The app reads a link's fragment once, at load, as it does for #plan=.
  const [changesLink] = useState(() => changeLinkFromURL() !== null);

  useEffect(() => {
    if (open) onOpen?.();
  }, [open, onOpen]);

  // The overlay covers the editor, so it is a modal dialog, as the phone's sheet is.
  const overlayRef = useRef<HTMLDivElement>(null);
  const overlay = open && !docked && variant !== 'phone';
  // Read as the store opens the panel, before the panel or the dialog takes the focus.
  const openerRef = useRef<Element | null>(null);
  useEffect(
    () =>
      useAskAiStore.subscribe((state, before) => {
        if (state.open && !before.open) openerRef.current = document.activeElement;
      }),
    []
  );
  useEffect(() => {
    if (!overlay) return;
    const opener = openerRef.current;
    return () => {
      // Show me moves the focus to a control; otherwise it goes back to the opener.
      if (opener instanceof HTMLElement && document.activeElement === document.body) opener.focus();
    };
  }, [overlay]);
  useEffect(() => {
    const container = overlayRef.current;
    if (!overlay || !container) return;
    // The panel focuses its question field when it is loaded; until then the dialog holds the focus.
    if (!container.contains(document.activeElement)) container.focus();
    const wrap = (event: KeyboardEvent): void => {
      // A key on the page behind the overlay, as after Apply removes the focused
      // card, reaches no editor shortcut. Escape closes the overlay before this runs.
      if (event.key !== 'Tab') {
        if (event.target instanceof Node && !container.contains(event.target)) {
          event.stopPropagation();
        }
        return;
      }
      const focusable = container.querySelectorAll<HTMLElement>(FOCUSABLE);
      const first = focusable.item(0) as HTMLElement | null;
      const last = focusable.item(focusable.length - 1) as HTMLElement | null;
      const at = document.activeElement;
      // A focused card that went away leaves the focus on the page; Tab brings it back in.
      if (!container.contains(at)) {
        event.preventDefault();
        ((event.shiftKey ? last : first) ?? container).focus();
        return;
      }
      // From the dialog itself, Tab and Shift+Tab also wrap inside it.
      if (event.shiftKey && (at === first || at === container)) {
        event.preventDefault();
        (last ?? container).focus();
      } else if (!event.shiftKey && (at === last || at === container)) {
        event.preventDefault();
        (first ?? container).focus();
      }
    };
    // On the document, so a Tab from outside the dialog reaches it too.
    document.addEventListener('keydown', wrap, true);
    return () => document.removeEventListener('keydown', wrap, true);
  }, [overlay]);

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

  // Changes from Ask AI on the docs apply here whether or not the app door is on.
  const handoff = changesLink && (
    <PanelErrorBoundary panelName="Ask AI changes">
      <Suspense fallback={null}>
        <AskAiChangesLink />
      </Suspense>
    </PanelErrorBoundary>
  );

  if (docked) {
    return (
      <>
        {handoff}
        {open && panel('docked')}
      </>
    );
  }
  if (variant !== 'phone') {
    return (
      <>
        {handoff}
        <TabletPanelOverlay isOpen={open} onClose={close} side="right">
          {open && (
            // Keys in the dialog stay out of the editor shortcuts, as in a design-system dialog.
            // eslint-disable-next-line jsx-a11y/no-noninteractive-element-interactions
            <div
              ref={overlayRef}
              role="dialog"
              aria-modal="true"
              aria-label={t('askAi.title')}
              tabIndex={-1}
              onKeyDown={(event) => event.stopPropagation()}
              className="h-full outline-none"
            >
              {panel('overlay')}
            </div>
          )}
        </TabletPanelOverlay>
      </>
    );
  }
  return (
    <>
      {handoff}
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
    </>
  );
}
