import { useImperativeHandle, useRef } from 'react';
import type { RefObject } from 'react';

/** Clear of the pointer, and of the edge of the view. */
const BESIDE_PX = 14;
const EDGE_PX = 8;

export interface NameTagHandle {
  /** In px of the window. */
  readonly moveTo: (x: number, y: number) => void;
}

interface NameTagProps {
  readonly handle: RefObject<NameTagHandle | null>;
  readonly name: string | null | undefined;
}

/** The name of what is under the pointer, beside the pointer. */
export function NameTag({ handle, name }: NameTagProps) {
  const tag = useRef<HTMLDivElement>(null);
  useImperativeHandle(handle, () => ({
    moveTo: (x, y) => {
      const el = tag.current;
      const view = el?.parentElement?.getBoundingClientRect();
      if (!el || !view) return;
      const left = Math.min(x - view.left + BESIDE_PX, view.width - el.offsetWidth - EDGE_PX);
      const under = y - view.top + BESIDE_PX;
      const top =
        under + el.offsetHeight + EDGE_PX > view.height
          ? y - view.top - BESIDE_PX - el.offsetHeight
          : under;
      el.style.transform = `translate(${Math.round(Math.max(EDGE_PX, left))}px, ${Math.round(top)}px)`;
    },
  }));

  return (
    <div
      ref={tag}
      aria-hidden="true"
      className={`pointer-events-none absolute left-0 top-0 z-30 whitespace-nowrap rounded-md border border-stroke-subtle bg-surface-elevated px-2 py-1 text-label text-content shadow-md ${
        name ? '[:not(:hover)>&]:invisible' : 'invisible'
      }`}
    >
      {name}
    </div>
  );
}
