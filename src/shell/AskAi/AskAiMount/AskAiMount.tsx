import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AskAiLoading } from '@/features/ask-ai/components/AskAiLoading';
import { useAskAiStore } from '@/features/ask-ai/store/askAiStore';
import type { AskAiMode } from '@/features/ask-ai/utils/askAiMode';
import { Dialog } from '@/design-system';
import { getEnglishTranslation, useTranslation } from '@/i18n';
import { changeLinkFromURL } from '@/shared/changes/changeLinkFragment';
import { useProposalReviewStore } from '@/shared/changes/proposalReview';
import { useBaseplateRouting } from '@/shared/hooks/useBaseplateRouting';
import { useDesignerRouting } from '@/shared/hooks/useDesignerRouting';
import { PanelErrorBoundary } from '@/shared/components/PanelErrorBoundary';
import { useKofiThanks } from '@/shared/supporter/kofiThanks';
import { lazyWithRetry, namedExport } from '@/shared/utils/lazyWithRetry';
import { TabletPanelOverlay, inOtherDialog } from '@/shell/Tablet/TabletPanelOverlay';
import { AskAiOfflineBoundary } from '../AskAiOfflineBoundary';
import { adapterOf, useAskAiAdapter } from '../adapters';
import { askAiPanel, preloadAskAiPanel, reloadAskAiPanel } from '@/shell/AskAi/askAiPanelLoader';
import { labelTargetsFor } from '../labelTargets';
import { controlFinder, noteOpenTool } from '../shownControl';
import { showDesignerSettings } from '@/features/bin-designer/utils/showDesignerSettings';
import { showBaseplateSettings } from '@/features/baseplate/utils/showBaseplateSettings';
import type { HelpRoute } from '@/shared/help/helpEntry';

const AskAiChangesLink = lazyWithRetry(() =>
  import('@/features/ask-ai/components/AskAiChangesLink').then(namedExport('AskAiChangesLink'))
);

const AskAiProposalReview = lazyWithRetry(() =>
  import('@/features/ask-ai/components/AskAiProposalReview').then(
    namedExport('AskAiProposalReview')
  )
);

const DesignProposalReview = lazyWithRetry(() =>
  import('../DesignProposalReview').then(namedExport('DesignProposalReview'))
);

const AskAiChangePreview = lazyWithRetry(() =>
  import('@/features/ask-ai/components/AskAiPanel').then(namedExport('AskAiChangePreview'))
);

/** Says that the panel's code is there, which a failed load must not claim. */
function OnShown({ run }: { readonly run: () => void }) {
  useEffect(run, [run]);
  return null;
}

const TOOLS: readonly AskAiMode[] = ['layout', 'designer', 'baseplate'];

const FOCUSABLE =
  'button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), a[href], [tabindex]:not([tabindex="-1"])';

export interface AskAiMountProps {
  /** desktop: the dock beside the work. */
  readonly variant: 'desktop' | 'tablet' | 'phone';
  /** The tool on screen, which the panel names to Ask AI with each question. */
  readonly mode: AskAiMode;
  /** Tablet: the left panel holds the controls that a label shows. */
  readonly onShowSidebar?: () => void;
  /** Tablet: Ask AI and the inspector share the right edge. */
  readonly onOpen?: () => void;
}

/**
 * Ask AI in each tool of the app: a dock beside the work on a desktop, an
 * overlay on a tablet, and a sheet on a phone. The shell mounts it once for
 * all tools, so the chat, the draft and the scroll stay as the reader moves
 * between them. A label in an answer shows its control where the tool has it
 * on screen; a phone shows none.
 */
export function AskAiMount({ variant, mode, onShowSidebar, onOpen }: AskAiMountProps) {
  const t = useTranslation();
  // Here, because this mount loads for each maker who can use the AI, and stays out of the startup files.
  useKofiThanks();
  const open = useAskAiStore((s) => s.open);
  const setOpen = useAskAiStore((s) => s.setOpen);
  const close = useCallback(() => setOpen(false), [setOpen]);
  const [AskAiPanel, setAskAiPanel] = useState(askAiPanel);
  const adapter = useAskAiAdapter(mode);
  const [panelLoaded, setPanelLoaded] = useState(false);
  const panelShown = useCallback(() => setPanelLoaded(true), []);
  const reloadPanel = useCallback(() => setAskAiPanel(() => reloadAskAiPanel()), []);
  // The app reads a link's fragment once, at load, as it does for #plan=.
  const [changesLink] = useState(() => changeLinkFromURL() !== null);
  const reviewKind = useProposalReviewStore((s) => s.review?.kind ?? null);
  const reviewing = reviewKind !== null;
  const layoutReview = reviewKind === 'layout';

  useEffect(() => {
    if (open) onOpen?.();
  }, [open, onOpen]);

  useEffect(() => {
    const onReach = (event: Event): void => {
      if (event.target instanceof Element && event.target.closest('[data-ask-ai-button]')) {
        preloadAskAiPanel();
      }
    };
    document.addEventListener('pointerover', onReach);
    document.addEventListener('focusin', onReach);
    return () => {
      document.removeEventListener('pointerover', onReach);
      document.removeEventListener('focusin', onReach);
    };
  }, []);

  // The overlay covers the tool, so it is a modal dialog, as the phone's sheet is.
  const overlayRef = useRef<HTMLDivElement>(null);
  const overlay = open && variant === 'tablet';
  // Read as the store opens the panel, before the panel or the dialog takes the focus.
  const openerRef = useRef<Element | null>(null);
  // This mount loads apart, so Ask AI can open first. Read at the first render,
  // before the open panel takes the focus.
  const [openedBefore] = useState(() =>
    useAskAiStore.getState().open ? document.activeElement : null
  );
  useEffect(() => {
    openerRef.current ??= openedBefore;
    return useAskAiStore.subscribe((state, before) => {
      if (state.open && !before.open) openerRef.current = document.activeElement;
    });
  }, [openedBefore]);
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
    // The review of a proposal is a dialog outside the overlay, and it takes the keys.
    if (!overlay || reviewing || !container) return;
    // The panel focuses its question field when it is loaded; until then the dialog holds the focus.
    if (!container.contains(document.activeElement)) container.focus();
    const wrap = (event: KeyboardEvent): void => {
      if (inOtherDialog(event.target, container)) return;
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
  }, [overlay, reviewing]);

  const { navigateToPlanner: leaveDesigner, navigateToDesigner } = useDesignerRouting();
  const { navigateToPlanner: leaveBaseplate, navigateToBaseplate } = useBaseplateRouting();
  const openTool = useCallback(
    async (tool: AskAiMode) => {
      if (tool === 'designer') navigateToDesigner();
      else if (tool === 'baseplate') navigateToBaseplate();
      else leaveDesigner();
      const there = adapterOf(tool);
      await there.settled?.();
      return there;
    },
    [navigateToDesigner, navigateToBaseplate, leaveDesigner]
  );
  const findControl = useMemo(() => {
    if (variant === 'phone') return undefined;
    // Off a desktop, a tool's settings can sit in an overlay that a jump does not open.
    const others =
      variant !== 'desktop'
        ? undefined
        : {
            tools: TOOLS.filter((tool) => tool !== mode).map((tool) => ({
              tool,
              targets: labelTargetsFor(tool),
            })),
            open: (tool: HelpRoute) => {
              if (tool === 'designer') showDesignerSettings();
              if (tool === 'baseplate') showBaseplateSettings();
              return openTool(tool);
            },
          };
    return controlFinder(
      labelTargetsFor(mode),
      (key) => [t(key), getEnglishTranslation(key)],
      others
    );
  }, [variant, mode, t, openTool]);
  useEffect(() => {
    noteOpenTool(mode);
    return () => noteOpenTool(null);
  }, [mode]);
  const onLeave = useCallback(
    (to: 'control' | 'plan') => {
      // A plan opens as a preview in the layout editor, so the reader goes there to see it.
      if (to === 'plan' && mode === 'designer') leaveDesigner();
      if (to === 'plan' && mode === 'baseplate') leaveBaseplate();
      if (variant === 'desktop') return;
      close();
      if (to === 'control' && variant === 'tablet' && mode === 'layout') onShowSidebar?.();
    },
    [variant, mode, close, onShowSidebar, leaveDesigner, leaveBaseplate]
  );

  const panel = (kind: 'docked' | 'overlay' | 'sheet') => (
    <PanelErrorBoundary panelName="Ask AI">
      <AskAiOfflineBoundary variant={kind} onClose={close} onOffline={reloadPanel}>
        <Suspense fallback={kind === 'docked' ? <AskAiLoading onClose={close} /> : null}>
          <AskAiPanel
            variant={kind}
            mode={mode}
            onClose={close}
            findControl={findControl}
            onLeave={onLeave}
            adapter={adapter}
            openTool={openTool}
          />
          <OnShown run={panelShown} />
        </Suspense>
      </AskAiOfflineBoundary>
    </PanelErrorBoundary>
  );

  // In the same place for each variant, and outside the panel: the view keeps the change that
  // waits as the panel closes, in place of building it again.
  const changePreview = panelLoaded && (
    <PanelErrorBoundary panelName="Ask AI changes">
      <Suspense fallback={null}>
        <AskAiChangePreview
          mode={mode}
          adapter={adapter}
          openTool={openTool}
          panelOpen={open}
          coversTool={variant === 'phone'}
          paused={reviewing}
        />
      </Suspense>
    </PanelErrorBoundary>
  );

  // Changes from Ask AI on the docs apply in the layout editor whether or not Ask AI is on in the app.
  const handoff = (changesLink || layoutReview) && mode === 'layout' && (
    <PanelErrorBoundary panelName="Ask AI changes">
      <Suspense fallback={null}>
        {changesLink && <AskAiChangesLink />}
        {layoutReview && <AskAiProposalReview />}
      </Suspense>
    </PanelErrorBoundary>
  );
  const designReview = reviewKind === 'design' && mode === 'designer' && (
    <PanelErrorBoundary panelName="Ask AI changes">
      <Suspense fallback={null}>
        <DesignProposalReview />
      </Suspense>
    </PanelErrorBoundary>
  );

  if (variant === 'desktop') {
    return (
      <>
        {handoff}
        {designReview}
        {changePreview}
        {open && <div className="h-full w-full min-w-0 animate-fade-in">{panel('docked')}</div>}
      </>
    );
  }
  if (variant === 'tablet') {
    return (
      <>
        {handoff}
        {designReview}
        {changePreview}
        <TabletPanelOverlay isOpen={open} onClose={close} side="right">
          {open && (
            // Keys in the dialog stay out of the editor shortcuts, as in a design-system dialog.
            // oxlint-disable-next-line jsx-a11y/no-noninteractive-element-interactions -- see the key note above
            <div
              ref={overlayRef}
              role="dialog"
              data-ask-ai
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
      {designReview}
      {changePreview}
      <Dialog.Root
        open={open}
        onClose={close}
        fullScreen="mobile"
        mobilePresentation="sheet"
        aria-label={t('askAi.title')}
      >
        <Dialog.Body padding="none" className="flex min-h-0 flex-1 flex-col">
          {open && panel('sheet')}
        </Dialog.Body>
      </Dialog.Root>
    </>
  );
}
