import { cloneElement, isValidElement, useId, useState } from 'react';
import type { KeyboardEvent, ReactElement, ReactNode } from 'react';
import { cn } from '../cn';
import { Kbd, formatShortcut } from '../Kbd';
import { interactiveTransition } from '../variants';

type TooltipPlacement = 'top' | 'bottom' | 'left' | 'right';

function mergeDescribedBy(existing: string | undefined, id: string): string {
  return existing ? `${existing} ${id}` : id;
}

/** A click also gives its button focus, and that focus must not hold the bubble open. */
function focusFromKeyboard(target: Element): boolean {
  try {
    return target.matches(':focus-visible');
  } catch {
    // A browser without the selector throws.
    return true;
  }
}

type TooltipAlign = 'center' | 'end';

const placementClasses: Record<TooltipPlacement, string> = {
  top: 'bottom-full mb-1.5',
  bottom: 'top-full mt-1.5',
  left: 'right-full top-1/2 -translate-y-1/2 mr-1.5',
  right: 'left-full top-1/2 -translate-y-1/2 ml-1.5',
};

const horizontalAlignClasses: Record<TooltipAlign, string> = {
  center: 'left-1/2 -translate-x-1/2',
  end: 'right-0',
};

function positionClasses(placement: TooltipPlacement, align: TooltipAlign): string {
  const vertical = placement === 'top' || placement === 'bottom';
  return vertical
    ? `${placementClasses[placement]} ${horizontalAlignClasses[align]}`
    : placementClasses[placement];
}

/** Entry drift toward the trigger, on the axis the placement does NOT center
    on — top/bottom center with translate-x, left/right with translate-y, so
    the motion class must never share that axis or it clobbers the centering. */
const hiddenMotionClasses: Record<TooltipPlacement, string> = {
  top: 'translate-y-0.5',
  bottom: '-translate-y-0.5',
  left: 'translate-x-0.5',
  right: '-translate-x-0.5',
};
const visibleMotionClasses: Record<TooltipPlacement, string> = {
  top: 'translate-y-0',
  bottom: 'translate-y-0',
  left: 'translate-x-0',
  right: 'translate-x-0',
};

export interface TooltipProps {
  /**
   * Tooltip text. Plain string only.
   */
  content: string;
  /**
   * Optional keyboard-shortcut suffix rendered as a Kbd chip after the
   * content. An array form (['Mod','Z']) is formatted per platform.
   */
  shortcut?: string | readonly string[];
  /**
   * Side of the trigger the bubble appears on.
   * @default 'top'
   */
  placement?: TooltipPlacement;
  /**
   * Horizontal alignment of a top or bottom bubble. `'end'` lines its right
   * edge up with the trigger's, for a trigger near the right of a narrow
   * scroll container: the hidden bubble keeps its layout box, so a centered
   * one that reaches past the container makes it scroll sideways.
   * Ignored for left and right placements.
   * @default 'center'
   */
  align?: TooltipAlign;
  /**
   * Delay before the bubble fades in, in milliseconds.
   * @default 300
   */
  delayMs?: number;
  /**
   * Render children without a tooltip (for conditional tooltips).
   * @default false
   */
  disabled?: boolean;
  /**
   * Trigger element(s) the tooltip describes.
   */
  children: ReactNode;
}

/**
 * Accessible replacement for native `title=` attributes.
 *
 * Shows on hover and keyboard focus, hides on Escape and on a press, and is announced by
 * screen readers via `role="tooltip"` + `aria-describedby`. Hidden entirely
 * on touch-only devices. Wraps the trigger in a span so it also works on
 * disabled buttons.
 *
 * @example
 * <Tooltip content="Undo" shortcut="⌘Z">
 *   <IconButton aria-label="Undo" icon={<UndoIcon />} />
 * </Tooltip>
 *
 * @example
 * // Vertical toolbar
 * <Tooltip content="Rectangle" shortcut="R" placement="right">
 *   <Button>...</Button>
 * </Tooltip>
 *
 * @example
 * // Conditional tooltip
 * <Tooltip content="Switch to draw tool" disabled={isActive}>
 *   <Button>Draw</Button>
 * </Tooltip>
 */
export function Tooltip({
  content,
  shortcut,
  placement = 'top',
  align = 'center',
  delayMs = 300,
  disabled = false,
  children,
}: TooltipProps): ReactNode {
  const id = useId();
  const [hovered, setHovered] = useState(false);
  const [focused, setFocused] = useState(false);
  const [dismissed, setDismissed] = useState(false);

  if (disabled) {
    return <>{children}</>;
  }

  const visible = (hovered || focused) && !dismissed;

  const handleKeyDown = (e: KeyboardEvent<HTMLSpanElement>): void => {
    if (e.key === 'Escape') {
      setDismissed(true);
    }
  };

  // Screen readers compute descriptions from the focused trigger element, not
  // ancestors, so aria-describedby must live on the child itself.
  const canAnnotateChild = isValidElement(children);
  const trigger = canAnnotateChild
    ? cloneElement(children as ReactElement<{ 'aria-describedby'?: string }>, {
        'aria-describedby': mergeDescribedBy(
          (children as ReactElement<{ 'aria-describedby'?: string }>).props['aria-describedby'],
          id
        ),
      })
    : children;

  return (
    // oxlint-disable-next-line jsx-a11y/no-static-element-interactions -- listeners only toggle tooltip visibility; the interactive child keeps its own semantics
    <span
      className="relative inline-flex"
      aria-describedby={canAnnotateChild ? undefined : id}
      // A dismissal ends where a new hover or focus starts, not where one ends:
      // the other of the two can still be on the trigger.
      onMouseEnter={() => {
        setHovered(true);
        setDismissed(false);
      }}
      onMouseLeave={() => setHovered(false)}
      onFocus={(e) => {
        setFocused(focusFromKeyboard(e.target));
        setDismissed(false);
      }}
      onBlur={() => setFocused(false)}
      onKeyDown={handleKeyDown}
      onClick={() => setDismissed(true)}
    >
      {trigger}
      <span
        role="tooltip"
        id={id}
        className={cn(
          'pointer-events-none absolute z-50 whitespace-nowrap',
          'rounded-md border border-stroke-subtle bg-surface-elevated shadow-lg',
          'px-2 py-1 text-xs text-content',
          interactiveTransition,
          positionClasses(placement, align),
          // opacity-only hiding keeps the description in the accessibility
          // tree (visibility:hidden would remove it).
          visible
            ? `opacity-100 ${visibleMotionClasses[placement]}`
            : `opacity-0 ${hiddenMotionClasses[placement]}`,
          '[@media(hover:none)]:hidden'
        )}
        style={{ transitionDelay: visible ? `${delayMs}ms` : '0ms' }}
      >
        {content}
        {shortcut !== undefined && (
          <Kbd className="ml-1.5">
            {Array.isArray(shortcut) ? formatShortcut(shortcut) : shortcut}
          </Kbd>
        )}
      </span>
    </span>
  );
}
