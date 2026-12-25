import { useEffect, useImperativeHandle, useLayoutEffect, useRef, useState } from 'react';
import type { RefObject } from 'react';
import { BarButton } from '../bars/BarButton';
import { IconFeatures } from '../previewIcons';
import { placeAtPoint, topOf } from './placeBeside';

export interface PickHintHandle {
  /** In px of the window. */
  readonly show: (x: number, y: number) => void;
}

interface PickHintProps {
  readonly handle: RefObject<PickHintHandle | null>;
  /** Why the click selected nothing. */
  readonly text: string;
  /** The list of features, which has what the model can't offer. Absent without one on the page. */
  readonly list?: { readonly label: string; readonly onOpen: () => void };
}

/** Says at the pointer why a click on the model did nothing. The next press anywhere closes it. */
export function PickHint({ handle, text, list }: PickHintProps) {
  const [at, setAt] = useState<{ readonly x: number; readonly y: number } | null>(null);
  const card = useRef<HTMLDivElement>(null);
  useImperativeHandle(handle, () => ({ show: (x, y) => setAt({ x, y }) }), []);

  useLayoutEffect(() => {
    const el = card.current;
    const view = el?.parentElement?.parentElement;
    if (!at || !el || !view) return;
    const { left, top, width, height } = view.getBoundingClientRect();
    const own = { width: el.offsetWidth, height: el.offsetHeight };
    const point = { x: at.x - left, y: at.y - top };
    const place = placeAtPoint(point, own, { width, height }, topOf(view));
    el.style.transform = `translate(${Math.round(place.x)}px, ${Math.round(place.y)}px)`;
  }, [at, text]);

  useEffect(() => {
    if (!at) return;
    const close = (): void => setAt(null);
    const onPress = ({ target }: Event): void => {
      if (!(target instanceof Node && card.current?.contains(target))) close();
    };
    // Tab is the way to its button.
    const onKeyDown = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') close();
      else if (e.key !== 'Tab') onPress(e);
    };
    window.addEventListener('pointerdown', onPress, true);
    window.addEventListener('wheel', onPress, { capture: true, passive: true });
    window.addEventListener('keydown', onKeyDown, true);
    return () => {
      window.removeEventListener('pointerdown', onPress, true);
      window.removeEventListener('wheel', onPress, true);
      window.removeEventListener('keydown', onKeyDown, true);
    };
  }, [at]);

  return (
    <div role="status">
      {at && (
        <div
          ref={card}
          className="absolute left-0 top-0 z-30 flex w-max max-w-[calc(100%-1rem)] flex-wrap items-center gap-x-1 rounded-lg border border-stroke-subtle bg-surface-elevated p-1 text-label text-content shadow-lg"
        >
          <span className="px-2 py-1">{text}</span>
          {list && (
            <BarButton
              form="inline"
              icon={<IconFeatures />}
              label={list.label}
              opensDialog
              onClick={() => {
                setAt(null);
                list.onOpen();
              }}
            />
          )}
        </div>
      )}
    </div>
  );
}
