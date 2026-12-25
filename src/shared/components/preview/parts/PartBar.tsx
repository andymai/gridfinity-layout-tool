import { useEffect, useImperativeHandle, useLayoutEffect, useRef, useState } from 'react';
import type { ReactNode, RefObject } from 'react';
import { flushSync } from 'react-dom';
import { Button } from '@/design-system';
import { EyeOffIcon, PencilIcon, TrashIcon, XIcon } from '@/design-system/Icon';
import { useTranslation } from '@/i18n';
import { ASK_AI_QUESTION_MAX, useAskAiEntry } from '@/shared/askAi/askAiEntry';
import { AskAiIcon } from '../bars/AskAiIcon';
import { viewCubeRoom } from '../ViewCube/viewCubePlace';
import { openMenuBoxes, useOpenMenus } from './openMenus';
import { PartAsk } from '@/shared/components/preview/parts/PartAsk';
import type { ScreenRect } from './placeBeside';
import { placeBeside, topOf } from './placeBeside';

/** What stands at an edge of the view carries the attribute, and the toolbar stays clear of it. */
function standingAt(edge: 'bottom' | 'right', view: HTMLElement): readonly ScreenRect[] {
  const { left, top } = view.getBoundingClientRect();
  const boxes = [...view.querySelectorAll(`[data-at-${edge}]`)].map((el) =>
    el.getBoundingClientRect()
  );
  if (edge === 'right') boxes.push(...openMenuBoxes());
  return boxes
    .filter((box) => box.width > 0)
    .map((box) => ({
      left: box.left - left,
      right: box.right - left,
      top: box.top - top,
      bottom: box.bottom - top,
    }));
}

export interface PartBarHandle {
  readonly moveTo: (place: ScreenRect) => void;
}

const BUTTON =
  'h-7 gap-1.5 rounded-md px-2 text-label font-medium text-content-secondary pointer-coarse:min-h-[44px] pointer-coarse:px-3';

const LINE = 'mx-0.5 h-4 w-px bg-stroke-subtle';

/** Fits every name that the app gives. The room for the words stays the same for each part, because they go along to the next one. */
const NAME_MAX = 90;

interface PartBarButtonProps {
  readonly ref?: RefObject<HTMLButtonElement | null>;
  readonly icon?: ReactNode;
  readonly onClick: () => void;
  readonly children: ReactNode;
}

export function PartBarButton({ ref, icon, onClick, children }: PartBarButtonProps) {
  return (
    <Button
      ref={ref}
      variant="ghost"
      size="sm"
      touchTarget={false}
      className={BUTTON}
      leftIcon={icon}
      onClick={onClick}
    >
      {children}
    </Button>
  );
}

interface PartBarProps {
  readonly handle: RefObject<PartBarHandle | null>;
  /** The name of the selected part. */
  readonly label: string;
  /** Something else has its room for now. The part stays selected. */
  readonly away?: boolean;
  /** The cube is in its corner, drawn by the 3D view and not part of the page. */
  readonly viewCube?: boolean;
  /** Each button is there only with something to do. */
  readonly onEdit?: () => void;
  /** Takes it out of the view only. */
  readonly onHide?: () => void;
  /** Takes a whole question, which begins with the name in `asksAs`. */
  readonly onAsk?: (question: string) => void;
  /** The name of the part in a question. Never a text from the design, which someone else can have written. */
  readonly asksAs?: string;
  readonly onRemove?: () => void;
  /** What stands after the name, before the buttons. */
  readonly children?: ReactNode;
  /** Its sizes, on a row of their own. */
  readonly numbers?: ReactNode;
}

/** The name of the selected part and what can be done with it, beside it in the 3D view. */
export function PartBar({
  handle,
  label,
  away = false,
  viewCube = false,
  onEdit,
  onHide,
  onAsk,
  asksAs = label,
  onRemove,
  children,
  numbers,
}: PartBarProps) {
  const t = useTranslation();
  const bar = useRef<HTMLDivElement>(null);
  const lastPlace = useRef<ScreenRect | null>(null);
  const isPressed = useRef(false);
  const held = useRef<AbortController | null>(null);
  useEffect(() => () => held.current?.abort(), []);
  const askButton = useRef<HTMLButtonElement>(null);
  const [askingOf, setAskingOf] = useState<string | null>(null);
  const hasBegun = useAskAiEntry((s) => s.begun.trim() !== '');
  // With words in it, the field goes along to the next part.
  const isAsking = onAsk !== undefined && askingOf !== null && (askingOf === label || hasBegun);
  if (isAsking && askingOf !== label) setAskingOf(label);

  const move = (place: ScreenRect): void => {
    lastPlace.current = place;
    const el = bar.current;
    const view = el?.parentElement;
    if (!el || !view || isPressed.current || held.current) return;
    const own = { width: el.offsetWidth, height: el.offsetHeight };
    const size = { width: view.clientWidth, height: view.clientHeight };
    const spot = placeBeside(place, own, size, {
      atBottom: [...standingAt('bottom', view), ...(viewCube ? [viewCubeRoom(size)] : [])],
      atRight: standingAt('right', view),
      topPx: topOf(view),
    });
    el.style.visibility = spot ? 'visible' : 'hidden';
    if (spot) el.style.transform = `translate(${Math.round(spot.x)}px, ${Math.round(spot.y)}px)`;
  };
  useImperativeHandle(handle, () => ({ moveTo: move }));
  // Its size follows its buttons and the language, and its room the panel at the right.
  const moveAgain = (): void => {
    if (lastPlace.current) move(lastPlace.current);
  };
  useLayoutEffect(moveAgain);
  useOpenMenus(moveAgain);

  // A press closes an open menu, and a button that moves away before the release gets no click.
  const holdStill = (): void => {
    isPressed.current = true;
    const letGo = (): void => {
      window.removeEventListener('mouseup', letGo);
      window.removeEventListener('blur', letGo);
      setTimeout(() => {
        isPressed.current = false;
        moveAgain();
      });
    };
    window.addEventListener('mouseup', letGo);
    // A release in another window is not reported here.
    window.addEventListener('blur', letGo);
  };

  // A new size moves the part, and the next press has to find its button where it was.
  const holdHere = (): void => {
    if (held.current) return;
    const hold = new AbortController();
    held.current = hold;
    const letGo = ({ target }: PointerEvent): void => {
      if (target instanceof Node && bar.current?.contains(target)) return;
      hold.abort();
      held.current = null;
      moveAgain();
    };
    const options = { capture: true, signal: hold.signal };
    window.addEventListener('pointermove', letGo, options);
    window.addEventListener('pointerdown', letGo, options);
  };

  // At once, because a phone opens its keyboard only for a focus inside the press.
  const openQuestion = (): void => flushSync(() => setAskingOf(label));
  const closeQuestion = (): void => {
    flushSync(() => setAskingOf(null));
    askButton.current?.focus();
  };

  return (
    <div
      ref={bar}
      role="toolbar"
      hidden={away}
      onMouseDownCapture={holdStill}
      aria-label={label}
      style={{ visibility: 'hidden' }}
      className="absolute left-0 top-0 z-30 w-max max-w-[calc(100%-1rem)] overflow-clip rounded-lg border border-stroke-subtle bg-surface-elevated p-1 shadow-lg"
    >
      <div className="flex flex-wrap items-center gap-x-2">
        <span className="flex min-w-0 items-center gap-0.5 pl-2">
          <span className="truncate text-label font-semibold text-content">{label}</span>
          {children}
        </span>
        {isAsking && (
          <Button
            iconOnly
            variant="ghost"
            size="sm"
            touchTarget={false}
            aria-label={t('common.close')}
            className="ml-auto h-7 w-7 rounded-md p-0 text-content-tertiary pointer-coarse:h-11 pointer-coarse:w-11"
            onClick={closeQuestion}
          >
            <XIcon size="xs" />
          </Button>
        )}
        {!isAsking && (onEdit || onHide || onAsk || onRemove) && (
          // On a row of its own, the line before it is outside of the bar and gets clipped.
          <span className="relative flex flex-wrap items-center gap-0.5 before:absolute before:-left-[5px] before:h-4 before:w-px before:bg-stroke-subtle">
            {onEdit && (
              <PartBarButton icon={<PencilIcon size="xs" />} onClick={onEdit}>
                {t('binDesigner.part.edit')}
              </PartBarButton>
            )}
            {onHide && (
              <PartBarButton icon={<EyeOffIcon size="xs" />} onClick={onHide}>
                {t('previewBar.hide')}
              </PartBarButton>
            )}
            {onAsk && (
              <PartBarButton ref={askButton} icon={<AskAiIcon />} onClick={openQuestion}>
                {t('askAi.title')}
              </PartBarButton>
            )}
            {onRemove && (
              <>
                {(onEdit || onHide || onAsk) && <span aria-hidden="true" className={LINE} />}
                <PartBarButton icon={<TrashIcon size="xs" />} onClick={onRemove}>
                  {t('binDesigner.part.remove')}
                </PartBarButton>
              </>
            )}
          </span>
        )}
      </div>
      {isAsking && (
        <PartAsk
          maxLength={ASK_AI_QUESTION_MAX - NAME_MAX - 2}
          onSend={(words) => {
            setAskingOf(null);
            onAsk(`${asksAs.slice(0, NAME_MAX)}: ${words}`);
          }}
          onClose={closeQuestion}
        />
      )}
      {numbers && !isAsking && <div onPointerDownCapture={holdHere}>{numbers}</div>}
    </div>
  );
}
