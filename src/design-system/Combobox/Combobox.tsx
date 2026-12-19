import {
  forwardRef,
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactNode,
} from 'react';
import { createPortal } from 'react-dom';
import { cn } from '../cn';
import { layerAboveDialog } from '../Dialog/layerAboveDialog';
import { interactiveTransition } from '../variants';

export interface ComboboxOption {
  /** Text inserted into the field when the option is chosen. */
  value: string;
  /** Display text (defaults to `value`). */
  label?: string;
  /** Muted trailing hint (e.g. a reason tag). */
  hint?: string;
}

/** Inline completion preview for the top prediction. */
export interface ComboboxGhost {
  /** Full value the ghost inserts when accepted. */
  value: string;
  /** The grey text shown after the caret (value minus the typed prefix). */
  completion: string;
}

type ComboboxSize = 'sm' | 'md' | 'lg';

export interface ComboboxProps {
  value: string;
  /** Fires on every keystroke. */
  onChange: (value: string) => void;
  /** Fires when a suggestion (option or ghost) is accepted. */
  onCommit?: (value: string, meta: { viaGhost: boolean; option?: ComboboxOption }) => void;
  /** Ranked options, already filtered by the caller. */
  options: ComboboxOption[];
  /** Inline ghost preview for the top prediction. */
  ghost?: ComboboxGhost | null;
  /** Whether to render the inline ghost (disable on touch/mobile). */
  enableInlineGhost?: boolean;
  /** Open the list as soon as the field is focused (proactive prediction). */
  openOnFocus?: boolean;
  placeholder?: string;
  maxLength?: number;
  disabled?: boolean;
  size?: ComboboxSize;
  id?: string;
  'aria-label'?: string;
  className?: string;
  inputClassName?: string;
  renderOption?: (option: ComboboxOption, state: { active: boolean }) => ReactNode;
}

// Kept as a plain string (composed with `cn` at render, not module init) so an
// imported class token can't resolve `undefined` under a chunk cycle.
const WRAPPER_STATIC =
  'relative inline-flex w-full items-center bg-surface border border-stroke rounded-md ' +
  'hover:border-stroke-strong focus-within:border-accent focus-within:ring-1 focus-within:ring-accent';

const wrapperSize: Record<ComboboxSize, string> = { sm: 'h-7', md: 'py-2', lg: 'h-12' };
const fieldSize: Record<ComboboxSize, string> = {
  sm: 'px-2 text-xs',
  md: 'px-3 text-sm',
  lg: 'px-4 text-base',
};

const LIST_MAX_HEIGHT_PX = 288;
// Room for the longest printer name with its bed size.
const LIST_MAX_WIDTH_PX = 360;
const LIST_GAP_PX = 4;
const VIEWPORT_MARGIN_PX = 8;

type ListPlacement = {
  width: 'max-content';
  minWidth: number;
  maxWidth: number;
  maxHeight: number;
  left?: number;
  right?: number;
  top?: number;
  bottom?: number;
};

interface Viewport {
  readonly width: number;
  readonly height: number;
}

/** The list sizes to its widest row, never narrower than the field, toward the side with more room. */
function placeList(field: DOMRect, viewport: Viewport): ListPlacement {
  const below = viewport.height - field.bottom - LIST_GAP_PX - VIEWPORT_MARGIN_PX;
  const above = field.top - LIST_GAP_PX - VIEWPORT_MARGIN_PX;
  const up = below < LIST_MAX_HEIGHT_PX && above > below;
  const roomRight = viewport.width - VIEWPORT_MARGIN_PX - field.left;
  const roomLeft = field.right - VIEWPORT_MARGIN_PX;
  const leftward = roomRight < LIST_MAX_WIDTH_PX && roomLeft > roomRight;
  const room = leftward ? roomLeft : roomRight;
  const base = {
    width: 'max-content' as const,
    minWidth: field.width,
    maxWidth: Math.max(field.width, Math.min(LIST_MAX_WIDTH_PX, room)),
    maxHeight: Math.max(0, Math.min(LIST_MAX_HEIGHT_PX, up ? above : below)),
  };
  const across = leftward
    ? { ...base, right: viewport.width - field.right }
    : { ...base, left: field.left };
  return up
    ? { ...across, bottom: viewport.height - field.top + LIST_GAP_PX }
    : { ...across, top: field.bottom + LIST_GAP_PX };
}

/**
 * Text input with a portal dropdown of ranked suggestions and optional inline
 * ghost completion. Generic and controlled — the caller owns filtering/ranking
 * and simply passes `options` (+ an optional `ghost`).
 *
 * Keyboard: ↑/↓ move the active option, Enter accepts it (or, with no active
 * option, closes the list and keeps the typed value), Tab/→ accept the ghost
 * (when the caret is at the end), Esc closes the list but keeps the value.
 */
export const Combobox = forwardRef<HTMLInputElement, ComboboxProps>(function Combobox(
  {
    value,
    onChange,
    onCommit,
    options,
    ghost = null,
    enableInlineGhost = true,
    openOnFocus = false,
    placeholder,
    maxLength,
    disabled,
    size = 'md',
    className,
    inputClassName,
    renderOption,
    id,
    'aria-label': ariaLabel,
  },
  ref
) {
  const listboxId = useId();
  const wrapperRef = useRef<HTMLDivElement>(null);
  const [focused, setFocused] = useState(false);
  const [dismissed, setDismissed] = useState(false);
  // Set when the user explicitly opens a closed, empty field with ArrowDown, so
  // the list can open even when `openOnFocus` is off and nothing is typed.
  const [manualOpen, setManualOpen] = useState(false);
  // Only the arrow keys set this (-1 = none). The top option is often a loose
  // match, so Enter keeps the typed text; pointer hover is CSS-only because a
  // list that opens under a resting pointer would otherwise pick Enter's row.
  const [storedActiveIndex, setActiveIndex] = useState(-1);
  const [rect, setRect] = useState<ListPlacement | null>(null);
  const [layer, setLayer] = useState<number | undefined>(undefined);

  const hasOptions = options.length > 0;
  const open =
    focused && !dismissed && hasOptions && (openOnFocus || manualOpen || value.trim().length > 0);
  const activeGhost =
    enableInlineGhost && ghost && focused && ghost.completion.length > 0 ? ghost : null;

  // The option set can shrink under the active row; an index past its end reads as none.
  const activeIndex = storedActiveIndex >= options.length ? -1 : storedActiveIndex;

  useLayoutEffect(() => {
    if (!open) return;
    setLayer(layerAboveDialog(wrapperRef.current));
    const update = () => {
      const r = wrapperRef.current?.getBoundingClientRect();
      if (r) setRect(placeList(r, { width: window.innerWidth, height: window.innerHeight }));
    };
    update();
    window.addEventListener('scroll', update, true);
    window.addEventListener('resize', update);
    return () => {
      window.removeEventListener('scroll', update, true);
      window.removeEventListener('resize', update);
    };
  }, [open]);

  const listShown = open && rect !== null;
  useEffect(() => {
    if (!listShown || activeIndex < 0) return;
    const option = document.getElementById(`${listboxId}-opt-${activeIndex}`);
    if (option && 'scrollIntoView' in option) option.scrollIntoView({ block: 'nearest' });
  }, [listShown, activeIndex, listboxId]);

  const clampValue = useCallback(
    (next: string) => (maxLength ? next.slice(0, maxLength) : next),
    [maxLength]
  );

  const commit = useCallback(
    (next: string, viaGhost: boolean, option?: ComboboxOption) => {
      const clamped = clampValue(next);
      onChange(clamped);
      onCommit?.(clamped, { viaGhost, option });
      setDismissed(true);
      setManualOpen(false);
      setActiveIndex(-1);
    },
    [clampValue, onChange, onCommit]
  );

  const caretAtEnd = () => {
    const el = wrapperRef.current?.querySelector('input');
    return !el || el.selectionStart === null || el.selectionStart === el.value.length;
  };

  const handleKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    // While an IME composes, Enter, the arrows and Escape belong to it. Safari
    // reports the Enter that ends a composition with keyCode 229 and isComposing
    // already false. The Escape that cancels a composition stops here, so a
    // window listener (a bottom sheet closes on Escape) never sees it, but it is
    // not prevented: the IME needs it.
    // oxlint-disable-next-line @typescript-eslint/no-deprecated -- no standard replacement for the 229 signal
    if (e.nativeEvent.isComposing || e.nativeEvent.keyCode === 229) {
      if (e.key === 'Escape') e.stopPropagation();
      return;
    }
    if (e.key === 'Escape') {
      if (open) {
        e.preventDefault();
        e.stopPropagation();
        setDismissed(true);
      }
      return;
    }
    if ((e.key === 'Tab' || e.key === 'ArrowRight') && activeGhost && caretAtEnd()) {
      // Tab always accepts the ghost; ArrowRight only completes at the caret end.
      e.preventDefault();
      commit(activeGhost.value, true);
      return;
    }
    if (!open) {
      if (e.key === 'ArrowDown' && hasOptions) {
        e.preventDefault();
        setDismissed(false);
        setManualOpen(true);
        setActiveIndex(0);
      }
      return;
    }
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActiveIndex((activeIndex + 1) % options.length);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActiveIndex(activeIndex <= 0 ? options.length - 1 : activeIndex - 1);
    } else if (e.key === 'Enter') {
      e.preventDefault();
      if (activeIndex >= 0 && activeIndex < options.length) {
        const option = options[activeIndex];
        commit(option.value, false, option);
      } else {
        setDismissed(true);
      }
    }
  };

  return (
    <div
      ref={wrapperRef}
      data-focus-ring
      className={cn(WRAPPER_STATIC, interactiveTransition, wrapperSize[size], className)}
    >
      {activeGhost && (
        <div
          aria-hidden="true"
          className={cn(
            'pointer-events-none absolute inset-0 flex select-none items-center',
            fieldSize[size]
          )}
        >
          <span className="invisible whitespace-pre">{value}</span>
          <span className="whitespace-pre text-content-tertiary">{activeGhost.completion}</span>
        </div>
      )}

      <input
        ref={ref}
        id={id}
        type="text"
        value={value}
        disabled={disabled}
        maxLength={maxLength}
        autoComplete="off"
        spellCheck={false}
        role="combobox"
        aria-label={ariaLabel}
        aria-expanded={open}
        aria-controls={listboxId}
        aria-autocomplete="list"
        aria-activedescendant={
          open && activeIndex >= 0 ? `${listboxId}-opt-${activeIndex}` : undefined
        }
        placeholder={activeGhost ? undefined : placeholder}
        onChange={(e) => {
          setDismissed(false);
          setActiveIndex(-1);
          onChange(clampValue(e.target.value));
        }}
        onFocus={() => {
          setFocused(true);
          setDismissed(false);
        }}
        onBlur={() => {
          setFocused(false);
          setManualOpen(false);
          setActiveIndex(-1);
        }}
        onKeyDown={handleKeyDown}
        className={cn(
          'relative w-full flex-1 bg-transparent text-content outline-none',
          'placeholder:text-content-tertiary',
          fieldSize[size],
          inputClassName
        )}
      />

      {open &&
        rect &&
        createPortal(
          <div
            id={listboxId}
            role="listbox"
            className="fixed z-50 overflow-y-auto rounded-lg border border-stroke bg-surface-elevated py-1 shadow-xl scrollbar-thin"
            style={{ ...rect, zIndex: layer }}
          >
            {options.map((option, index) => {
              const active = index === activeIndex;
              return (
                // oxlint-disable-next-line jsx-a11y/click-events-have-key-events -- listbox option; keyboard handled on the combobox input (Arrow/Enter), options aren't individually focusable
                <div
                  key={`${option.value}-${index}`}
                  id={`${listboxId}-opt-${index}`}
                  role="option"
                  aria-selected={active}
                  tabIndex={-1}
                  // Prevent the input blur that would close the list before click lands.
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => commit(option.value, false, option)}
                  className={cn(
                    'flex cursor-pointer items-center justify-between gap-3 px-3 py-2 text-left text-sm',
                    active
                      ? 'bg-surface-hover text-content'
                      : 'text-content-secondary hover:bg-surface-hover hover:text-content'
                  )}
                >
                  {renderOption ? (
                    renderOption(option, { active })
                  ) : (
                    <>
                      <span className="truncate">{option.label ?? option.value}</span>
                      {option.hint && (
                        <span className="flex-shrink-0 text-xs text-content-tertiary">
                          {option.hint}
                        </span>
                      )}
                    </>
                  )}
                </div>
              );
            })}
          </div>,
          document.body
        )}
    </div>
  );
});
