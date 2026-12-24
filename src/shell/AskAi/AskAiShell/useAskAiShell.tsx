import { useEffect, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { SHORTCUTS } from '@/core/constants';
import { AskAiButton } from '@/features/ask-ai/components/AskAiButton';
import { useAskAiStore } from '@/features/ask-ai/store/askAiStore';
import type { AskAiMode } from '@/features/ask-ai/utils/askAiMode';
import { trackAskAiOpened } from '@/shared/analytics/posthog/events';
import { useAskAiEntry } from '@/shared/askAi/askAiEntry';
import { MutationsContext } from '@/shared/contexts';
import { useViewStore } from '@/core/store/view';
import { useResponsive } from '@/shared/hooks/useResponsive';
import type { AskAiSlots } from '@/shared/types/askAiSlots';
import { LazyAskAiMount } from '../AskAiMount';
import { useMutationsRelay } from '../mutationsRelay';
import { DockFrame } from './DockFrame';
import { DockSlot } from './DockSlot';
import { dockLayout, useDockWidth } from './dockWidth';

/** dock: a column in the page's main row, at every desktop width. */
export type AskAiShellVariant = 'dock' | 'tablet' | 'phone';

export interface AskAiShellOptions {
  readonly isDesignerRoute: boolean;
  readonly isBaseplateRoute: boolean;
  /** Any page but the layout editor; Ask AI shows in the three tools only. */
  readonly isNonLayoutRoute: boolean;
  /** Tablet: the left panel holds the controls that a label shows. */
  readonly openLeftPanel?: () => void;
  /** Tablet: Ask AI and the inspector share the right edge. */
  readonly closeRightPanel?: () => void;
}

/** The tool on screen, or null on a page that is not a tool, which shows no Ask AI. */
export function askAiModeOf(routes: AskAiShellOptions): AskAiMode | null {
  if (routes.isDesignerRoute) return 'designer';
  if (routes.isBaseplateRoute) return 'baseplate';
  return routes.isNonLayoutRoute ? null : 'layout';
}

export interface AskAiShell {
  /** What the shell hands each tool's page. */
  readonly slots: AskAiSlots;
  /** The panel itself, rendered once beside the route's content. */
  readonly mount: ReactNode;
  /** The panel is a dock in the layout editor's row, in the right panel's place. */
  readonly docked: boolean;
}

// The side panels' width transition takes 200 ms; the grid fits to the room after it.
const REFIT_DELAY_MS = 250;
// The tablet overlay's panel is 400 px wide.
const OVERLAY_WIDTH = '400px';

export function askAiVariant(isMobile: boolean, isTablet: boolean): AskAiShellVariant {
  if (isMobile) return 'phone';
  return isTablet ? 'tablet' : 'dock';
}

/**
 * Ask AI around the tools: each tool's header gets the Ask AI button, and on
 * a desktop the panel sits at the right end of the tool's main row, under its
 * header. The shell renders the panel once, and each page places the slots.
 */
export function useAskAiShell(options: AskAiShellOptions): AskAiShell {
  const mode = askAiModeOf(options);
  const { isMobile, isTablet, viewportWidth } = useResponsive();
  const variant = askAiVariant(isMobile, isTablet);
  const open = useAskAiStore((s) => s.open);
  const available = useAskAiStore((s) => s.available);
  const inspectorShown = useViewStore((s) => s.rightPanelPeek);
  const toolsShown = useViewStore((s) => s.leftPanelPeek);
  const chosenWidth = useDockWidth((s) => s.width);
  const mutations = useMutationsRelay((s) => s.mutations);
  // The portal's own element passes its box through, so the wrapper inside lays it out.
  const [dock] = useState(() => {
    const el = document.createElement('div');
    el.className = 'contents';
    return el;
  });
  const desktop = variant === 'dock';
  const layout = desktop && mode !== null ? dockLayout(viewportWidth, chosenWidth, mode) : null;
  const shown = layout !== null && open;

  // In the layout editor the open dock holds the right panel's place.
  const docked = shown && mode === 'layout';
  useEffect(() => {
    useViewStore.getState().setRightPanelYielded(docked);
  }, [docked]);

  // In a narrow window the tool's left panel gives its room to the work area:
  // a panel that the reader made wide narrows first, then the panel gives way.
  const yieldsLeft = shown && layout.yieldLeft;
  const leftRoom = shown && !layout.yieldLeft ? layout.leftRoom : null;
  useEffect(() => {
    useViewStore.getState().setLeftPanelYielded(yieldsLeft);
  }, [yieldsLeft]);
  useEffect(() => {
    useViewStore.getState().setLeftPanelRoom(leftRoom);
  }, [leftRoom]);

  // The grid's room changes when the open dock comes or goes in the layout
  // editor, when a drag or the window changes its width, and when a side panel
  // gives way or shows beside it. The drawer then fits to the new room.
  const gridRoom = docked
    ? [inspectorShown, toolsShown, layout.yieldLeft, layout.width].join(':')
    : 'none';
  const lastRoom = useRef(gridRoom);
  useEffect(() => {
    if (lastRoom.current === gridRoom) return;
    lastRoom.current = gridRoom;
    if (mode !== 'layout') return;
    const timer = window.setTimeout(
      () => window.dispatchEvent(new CustomEvent('fit-to-screen')),
      REFIT_DELAY_MS
    );
    return () => window.clearTimeout(timer);
  }, [gridRoom, mode]);

  // Ctrl or Cmd with I opens Ask AI from anywhere in a tool, also from a field.
  // Capture phase: the tablet overlay and the phone sheet keep keys from the
  // page, so the shortcut would not come back from inside them. Another
  // dialog keeps the key, as it keeps every other shortcut.
  const tool = mode !== null;
  useEffect(() => {
    if (!tool) return;
    const onKey = (event: KeyboardEvent): void => {
      if (!(event.ctrlKey || event.metaKey) || event.shiftKey || event.altKey) return;
      if (event.key.toLowerCase() !== SHORTCUTS.ASK_AI) return;
      if (!useAskAiStore.getState().available) return;
      const target = event.target instanceof Element ? event.target : null;
      const inAskAi = Boolean(target?.closest('#ask-ai-panel, [data-ask-ai]'));
      if (!inAskAi && target?.closest('[role="dialog"], [aria-modal="true"]')) return;
      event.preventDefault();
      useAskAiStore.getState().focusQuestion();
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [tool]);

  /** What the last question was about, as it stands in front of it. */
  const lead = useRef('');
  useEffect(() => {
    if (!tool || !available) return;
    useAskAiEntry.setState({
      ask: ({ way, text, about, scan }) => {
        const store = useAskAiStore.getState();
        if (about === undefined) {
          if (text) store.setDraft(text);
          useAskAiStore.setState({ scan: scan ?? null });
        } else {
          const { draft } = store;
          const begun = draft.startsWith(lead.current) ? draft.slice(lead.current.length) : draft;
          lead.current = `${about}: `;
          store.setDraft(lead.current + begun);
        }
        store.focusQuestion(way);
      },
    });
    return () => useAskAiEntry.setState({ ask: null });
  }, [tool, available]);

  useEffect(() => {
    if (open && mode !== null) trackAskAiOpened(useAskAiStore.getState().way, mode);
  }, [open, mode]);

  // Toasts and other fixed parts at the bottom right move left of the open
  // panel: the dock and the tablet overlay. A phone shows its toasts at the top.
  const room = shown
    ? `${layout.width}px`
    : open && tool && variant === 'tablet'
      ? OVERLAY_WIDTH
      : '0px';
  useEffect(() => {
    document.documentElement.style.setProperty('--ask-ai-dock', room);
  }, [room]);

  const slots = useMemo<AskAiSlots>(
    () => (tool ? { AskAiButton, askAiDock: desktop ? <DockSlot dock={dock} /> : null } : {}),
    [tool, desktop, dock]
  );

  if (mode === null) return { slots, mount: null, docked: false };
  // The layout editor's tablet panels share the right edge with the overlay.
  // Elsewhere they are not on screen, and their open state is the reader's
  // setting for the layout editor, so Ask AI leaves it alone.
  const tabletLayout = variant === 'tablet' && mode === 'layout';
  const panel = (
    <MutationsContext.Provider value={mutations}>
      <LazyAskAiMount
        variant={desktop ? 'desktop' : variant}
        mode={mode}
        onShowSidebar={tabletLayout ? options.openLeftPanel : undefined}
        onOpen={tabletLayout ? options.closeRightPanel : undefined}
      />
    </MutationsContext.Provider>
  );
  return {
    slots,
    mount: layout
      ? createPortal(
          <DockFrame open={open} width={layout.width} maxWidth={layout.maxWidth}>
            {panel}
          </DockFrame>,
          dock
        )
      : panel,
    docked: desktop && mode === 'layout',
  };
}
