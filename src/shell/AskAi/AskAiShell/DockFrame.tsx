import { useRef, useState } from 'react';
import type { KeyboardEvent, PointerEvent, ReactNode } from 'react';
import { cn } from '@/design-system';
import { useTranslation } from '@/i18n';
import { DOCK_WIDTH, useDockWidth } from './dockWidth';

export interface DockFrameProps {
  readonly open: boolean;
  /** The dock's width on screen. */
  readonly width: number;
  /** The widest that a drag can make the dock in this window. */
  readonly maxWidth: number;
  readonly children: ReactNode;
}

const KEY_STEP = 16;

interface Drag {
  readonly startX: number;
  readonly startWidth: number;
  last: number;
}

/**
 * The desktop dock's column, with a handle on its left edge. A drag shows its
 * width here and saves it on release, so the app renders once for each drag.
 * The frame holds its width while the panel's code loads, so the work area
 * fits once, to the final room.
 */
export function DockFrame({ open, width, maxWidth, children }: DockFrameProps) {
  const t = useTranslation();
  const [dragWidth, setDragWidth] = useState<number | null>(null);
  const drag = useRef<Drag | null>(null);
  const shown = dragWidth ?? width;
  const fit = (next: number): number =>
    Math.round(Math.max(DOCK_WIDTH.min, Math.min(maxWidth, next)));

  const start = (event: PointerEvent<HTMLDivElement>): void => {
    if (event.button !== 0) return;
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    drag.current = { startX: event.clientX, startWidth: shown, last: shown };
    setDragWidth(shown);
  };
  const move = (event: PointerEvent<HTMLDivElement>): void => {
    const active = drag.current;
    if (!active) return;
    active.last = fit(active.startWidth + active.startX - event.clientX);
    setDragWidth(active.last);
  };
  const end = (): void => {
    const active = drag.current;
    if (!active) return;
    drag.current = null;
    setDragWidth(null);
    // A press with no move keeps the chosen width, which a narrow window can show cut.
    if (active.last !== active.startWidth) useDockWidth.getState().setWidth(active.last);
  };
  const onKey = (event: KeyboardEvent<HTMLDivElement>): void => {
    const next =
      event.key === 'ArrowLeft'
        ? fit(shown + KEY_STEP)
        : event.key === 'ArrowRight'
          ? fit(shown - KEY_STEP)
          : event.key === 'Home'
            ? DOCK_WIDTH.min
            : event.key === 'End'
              ? maxWidth
              : null;
    if (next === null) return;
    event.preventDefault();
    // The layout editor's own arrow keys move the selected bin.
    event.stopPropagation();
    useDockWidth.getState().setWidth(next);
  };

  return (
    <div
      className={open ? 'relative flex h-full flex-none' : 'contents'}
      style={open ? { width: shown } : undefined}
    >
      {open && (
        <div
          role="separator"
          tabIndex={0}
          aria-orientation="vertical"
          aria-label={t('askAi.resize')}
          aria-valuenow={shown}
          aria-valuemin={DOCK_WIDTH.min}
          aria-valuemax={maxWidth}
          title={t('askAi.resizeHint')}
          className="group absolute inset-y-0 -left-1 z-10 w-2 cursor-col-resize touch-none select-none focus-visible:outline-none"
          onPointerDown={start}
          onPointerMove={move}
          onPointerUp={end}
          onPointerCancel={end}
          onLostPointerCapture={end}
          onDoubleClick={() => useDockWidth.getState().reset()}
          onKeyDown={onKey}
        >
          <div
            className={cn(
              'absolute inset-y-0 left-1 w-px transition-colors group-hover:bg-accent/60 group-focus-visible:bg-accent',
              dragWidth === null ? 'bg-transparent' : 'bg-accent'
            )}
          />
        </div>
      )}
      {children}
    </div>
  );
}
