/**
 * Resizable, collapsible side panel frame (compound component).
 *
 * Generalizes the cutout workspace's inspector dock: a fixed column docked to
 * one edge, drag-or-keyboard resizable on its inner edge, collapsible to a
 * thin rail, with width + collapsed state persisted per `persistKey`.
 *
 * Composition:
 *   <SidePanel.Root side="right" persistKey="…" labels={{…}} railTitle="…">
 *     <SidePanel.Header>title + actions</SidePanel.Header>
 *     …anything (e.g. a tab strip)…
 *     <SidePanel.Body>scrolling content</SidePanel.Body>
 *   </SidePanel.Root>
 *
 * The Header paints a scroll shadow once the Body has scrolled. All strings
 * arrive via the `labels` prop — the design system never translates.
 */

import { createContext, useCallback, useContext, useRef, useState, type ReactNode } from 'react';
import { cn } from '../cn';
import { showFoldProps, useRevealWithin } from '../showMe';
import { IconButton } from '../IconButton';
import { Tooltip } from '../Tooltip';
import { ChevronDoubleLeftIcon, ChevronDoubleRightIcon } from '../Icon';
import {
  loadPanelCollapsed,
  loadPanelWidth,
  savePanelCollapsed,
  savePanelWidth,
} from './sidePanelStorage';

export interface SidePanelLabels {
  /** Accessible label for the collapse button in the header. */
  readonly collapse: string;
  /** Accessible label for the expand button on the collapsed rail. */
  readonly expand: string;
  /** Accessible label for the resize handle. */
  readonly resize: string;
}

interface SidePanelContextValue {
  isScrolled: boolean;
  setIsScrolled: (scrolled: boolean) => void;
  toggleCollapsed: () => void;
  labels: SidePanelLabels;
  side: 'left' | 'right';
}

const SidePanelContext = createContext<SidePanelContextValue | null>(null);

function useSidePanelContext(): SidePanelContextValue {
  const context = useContext(SidePanelContext);
  if (!context) {
    throw new Error('SidePanel parts must be used within SidePanel.Root');
  }
  return context;
}

/** Width change per arrow-key press on the resize handle. */
const KEYBOARD_RESIZE_STEP = 16;

const collapseButtonClasses =
  'flex-shrink-0 rounded-md p-1.5 text-content-tertiary transition-colors hover:bg-surface-hover hover:text-content disabled:pointer-events-none disabled:opacity-40';

export interface SidePanelRootProps {
  /**
   * Which app edge the panel is docked to; the resize handle sits on the
   * opposite (inner) edge.
   * @default 'right'
   */
  side?: 'left' | 'right';
  minWidth?: number;
  maxWidth?: number;
  defaultWidth?: number;
  /**
   * The widest that the panel shows for now, such as the room beside a dock.
   * The width that the reader chose stays, and shows again when the cap goes.
   */
  widthCap?: number;
  /**
   * localStorage key prefix for width + collapsed persistence
   * (`${persistKey}-width`, `${persistKey}-collapsed`). Omit for
   * session-only state.
   */
  persistKey?: string;
  labels: SidePanelLabels;
  /** Vertical title text shown on the collapsed rail. */
  railTitle?: string;
  /** Extra content rendered on the collapsed rail below the title. */
  railExtra?: ReactNode;
  defaultCollapsed?: boolean;
  onCollapsedChange?: (collapsed: boolean) => void;
  /**
   * Another panel needs this one's room. The panel then shows as its rail
   * unless `shown`, and its own collapsed setting stays as it is. The children
   * stay mounted behind the rail. While shown, a bar at the top holds the
   * collapse button, so a panel that yields has no `SidePanel.Header`.
   */
  yielded?: SidePanelYield;
  className?: string;
  children: ReactNode;
}

export interface SidePanelYield {
  readonly shown: boolean;
  readonly onToggle: () => void;
}

function SidePanelRoot({
  side = 'right',
  minWidth = 220,
  maxWidth = 420,
  defaultWidth = 288,
  widthCap,
  persistKey,
  labels,
  railTitle,
  railExtra,
  defaultCollapsed = false,
  onCollapsedChange,
  yielded,
  className,
  children,
}: SidePanelRootProps) {
  const [width, setWidth] = useState(() =>
    persistKey
      ? loadPanelWidth(persistKey, { min: minWidth, max: maxWidth, fallback: defaultWidth })
      : defaultWidth
  );
  const [collapsed, setCollapsed] = useState(() =>
    persistKey ? loadPanelCollapsed(persistKey, defaultCollapsed) : defaultCollapsed
  );
  const [isScrolled, setIsScrolled] = useState(false);
  const panelRef = useRef<HTMLElement>(null);
  const draggingRef = useRef(false);

  const persistWidth = useCallback(
    (next: number) => {
      if (persistKey) savePanelWidth(persistKey, next);
    },
    [persistKey]
  );

  const toggleCollapsed = useCallback(() => {
    setCollapsed((prev) => {
      const next = !prev;
      if (persistKey) savePanelCollapsed(persistKey, next);
      onCollapsedChange?.(next);
      return next;
    });
  }, [persistKey, onCollapsedChange]);

  const widest =
    widthCap === undefined ? maxWidth : Math.max(minWidth, Math.min(maxWidth, widthCap));
  const clampWidth = useCallback(
    (v: number) => Math.max(minWidth, Math.min(widest, v)),
    [minWidth, widest]
  );

  const handleResizeStart = useCallback(
    (e: React.PointerEvent) => {
      e.preventDefault();
      draggingRef.current = true;
      e.currentTarget.setPointerCapture(e.pointerId);

      // A press with no move keeps the saved width, which a cap can show cut.
      let moved = false;
      const handleMove = (moveEvent: PointerEvent) => {
        if (!draggingRef.current || !panelRef.current) return;
        const rect = panelRef.current.getBoundingClientRect();
        const next =
          side === 'right' ? rect.right - moveEvent.clientX : moveEvent.clientX - rect.left;
        moved = true;
        setWidth(clampWidth(next));
      };

      const handleUp = () => {
        draggingRef.current = false;
        document.removeEventListener('pointermove', handleMove);
        document.removeEventListener('pointerup', handleUp);
        document.removeEventListener('pointercancel', handleUp);
        if (moved && panelRef.current) {
          persistWidth(panelRef.current.getBoundingClientRect().width);
        }
      };

      document.addEventListener('pointermove', handleMove);
      document.addEventListener('pointerup', handleUp);
      // Cancelled gestures (OS interruption, lost capture) must also end the drag,
      // otherwise draggingRef stays true and the panel keeps resizing on later moves.
      document.addEventListener('pointercancel', handleUp);
    },
    [side, clampWidth, persistWidth]
  );

  const handleResizeKeyDown = useCallback(
    (e: React.KeyboardEvent) => {
      // Arrow keys move the handle in screen direction, like a window splitter:
      // the same key grows one side and shrinks the other depending on `side`.
      const growKey = side === 'right' ? 'ArrowLeft' : 'ArrowRight';
      const shrinkKey = side === 'right' ? 'ArrowRight' : 'ArrowLeft';
      let next: number | null = null;
      if (e.key === growKey) next = clampWidth(clampWidth(width) + KEYBOARD_RESIZE_STEP);
      else if (e.key === shrinkKey) next = clampWidth(clampWidth(width) - KEYBOARD_RESIZE_STEP);
      else if (e.key === 'Home') next = minWidth;
      else if (e.key === 'End') next = widest;
      if (next !== null) {
        e.preventDefault();
        setWidth(next);
        persistWidth(next);
      }
    },
    [side, width, clampWidth, minWidth, widest, persistWidth]
  );

  const borderSide = side === 'right' ? 'border-l' : 'border-r';
  const CollapseIcon = side === 'right' ? ChevronDoubleLeftIcon : ChevronDoubleRightIcon;
  const toggle = yielded ? yielded.onToggle : toggleCollapsed;
  const contentRef = useRef<HTMLDivElement>(null);
  useRevealWithin(contentRef, () => {
    if (yielded && !yielded.shown) yielded.onToggle();
  });

  const rail = (
    <>
      <Tooltip content={labels.expand} placement={side === 'right' ? 'left' : 'right'}>
        <IconButton
          type="button"
          variant="ghost"
          size="sm"
          touchTarget={false}
          onClick={toggle}
          className={collapseButtonClasses}
          aria-expanded={false}
          aria-label={labels.expand}
        >
          <CollapseIcon size="sm" />
        </IconButton>
      </Tooltip>
      {railTitle && (
        <span
          className="mt-3 text-micro font-semibold uppercase tracking-wider text-content-tertiary"
          style={{ writingMode: 'vertical-rl' }}
        >
          {railTitle}
        </span>
      )}
      {railExtra}
    </>
  );

  if (collapsed && !yielded) {
    return (
      <aside
        className={cn(
          'flex w-12 flex-shrink-0 flex-col items-center py-2',
          borderSide,
          'border-stroke-subtle bg-surface-secondary',
          className
        )}
      >
        {rail}
      </aside>
    );
  }

  const railed = yielded !== undefined && !yielded.shown;
  // `width` stays the reader's choice while a cap shows the panel narrower.
  const shownWidth = clampWidth(width);
  const HideIcon = side === 'right' ? ChevronDoubleRightIcon : ChevronDoubleLeftIcon;
  return (
    <SidePanelContext.Provider
      value={{ isScrolled, setIsScrolled, toggleCollapsed: toggle, labels, side }}
    >
      <aside
        ref={panelRef}
        className={cn(
          'relative flex flex-shrink-0 flex-col overflow-hidden',
          railed && 'w-12 items-center py-2',
          borderSide,
          'border-stroke-subtle bg-surface-secondary',
          className
        )}
        style={railed ? undefined : { width: shownWidth }}
      >
        {railed ? (
          rail
        ) : (
          <div
            className={cn(
              'group absolute inset-y-0 z-10 w-2 cursor-col-resize select-none',
              side === 'right' ? '-left-1' : '-right-1',
              'focus-visible:outline-none'
            )}
            role="separator"
            onPointerDown={handleResizeStart}
            onKeyDown={handleResizeKeyDown}
            tabIndex={0}
            aria-orientation="vertical"
            aria-label={labels.resize}
            aria-valuenow={Math.round(shownWidth)}
            aria-valuemin={minWidth}
            aria-valuemax={widest}
          >
            <div
              className={cn(
                'absolute inset-y-0 w-px bg-transparent transition-colors group-hover:bg-accent/60 group-focus-visible:bg-accent',
                side === 'right' ? 'left-1' : 'right-1'
              )}
            />
          </div>
        )}
        {yielded?.shown && (
          <div className="flex flex-shrink-0 items-center border-b border-stroke-subtle px-2 py-1">
            <Tooltip content={labels.collapse} placement={side === 'right' ? 'left' : 'right'}>
              <IconButton
                type="button"
                variant="ghost"
                size="sm"
                touchTarget={false}
                onClick={toggle}
                className={collapseButtonClasses}
                aria-expanded
                aria-label={labels.collapse}
              >
                <HideIcon size="sm" />
              </IconButton>
            </Tooltip>
          </div>
        )}
        {/* One element at one place in every state, so the children stay mounted. */}
        <div
          ref={contentRef}
          hidden={railed}
          {...showFoldProps}
          className={railed ? undefined : yielded ? 'flex min-h-0 flex-1 flex-col' : 'contents'}
        >
          {children}
        </div>
      </aside>
    </SidePanelContext.Provider>
  );
}

export interface SidePanelHeaderProps {
  children?: ReactNode;
  className?: string;
}

/** Header row with the collapse button; paints a shadow once the Body scrolls. */
function SidePanelHeader({ children, className }: SidePanelHeaderProps) {
  const { isScrolled, toggleCollapsed, labels, side } = useSidePanelContext();
  const CollapseIcon = side === 'right' ? ChevronDoubleRightIcon : ChevronDoubleLeftIcon;
  return (
    <div
      className={cn(
        'flex flex-shrink-0 flex-col border-b border-stroke-subtle transition-shadow duration-200',
        isScrolled && 'shadow-elevated',
        className
      )}
    >
      <div className="flex items-center gap-2 px-4 py-2">
        <Tooltip content={labels.collapse} placement="bottom">
          <IconButton
            type="button"
            variant="ghost"
            size="sm"
            touchTarget={false}
            onClick={toggleCollapsed}
            className={collapseButtonClasses}
            aria-expanded
            aria-label={labels.collapse}
          >
            <CollapseIcon size="sm" />
          </IconButton>
        </Tooltip>
        {children}
      </div>
    </div>
  );
}

export interface SidePanelTitleProps {
  children: ReactNode;
}

function SidePanelTitle({ children }: SidePanelTitleProps) {
  return <span className="text-xs font-semibold text-content-secondary">{children}</span>;
}

export interface SidePanelBodyProps {
  children: ReactNode;
  className?: string;
}

/** The scrolling content region; drives the Header's scroll shadow. */
function SidePanelBody({ children, className }: SidePanelBodyProps) {
  const { setIsScrolled } = useSidePanelContext();
  const handleScroll = useCallback(
    (e: React.UIEvent<HTMLDivElement>) => {
      setIsScrolled(e.currentTarget.scrollTop > 0);
    },
    [setIsScrolled]
  );
  return (
    <div
      onScroll={handleScroll}
      className={cn('flex min-h-0 flex-1 flex-col overflow-y-auto scrollbar-thin', className)}
    >
      {children}
    </div>
  );
}

export const SidePanel = {
  Root: SidePanelRoot,
  Header: SidePanelHeader,
  Title: SidePanelTitle,
  Body: SidePanelBody,
};
