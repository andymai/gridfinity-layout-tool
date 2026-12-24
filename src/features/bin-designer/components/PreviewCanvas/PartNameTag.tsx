import { useImperativeHandle, useMemo, useRef } from 'react';
import type { RefObject } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { useDisplayedDesigner } from '@/features/bin-designer/store/displayedDesign';
import { partName } from '@/features/bin-designer/utils/partName';
import { binParts } from '@/features/bin-designer/utils/partRegions';
import { useTranslation } from '@/i18n';

/** Clear of the pointer, and of the edge of the view. */
const BESIDE_PX = 14;
const EDGE_PX = 8;

export interface PartNameTagHandle {
  /** In px of the window. */
  readonly moveTo: (x: number, y: number) => void;
}

/** The name of the part under the pointer, beside the pointer. */
export function PartNameTag({ handle }: { readonly handle: RefObject<PartNameTagHandle | null> }) {
  const t = useTranslation();
  const { hoveredKey, params } = useDisplayedDesigner(
    useShallow((s) => ({ hoveredKey: s.ui.hoveredPartKey, params: s.params }))
  );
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

  const part = useMemo(
    () => (hoveredKey === null ? undefined : binParts(params).find((p) => p.key === hoveredKey)),
    [hoveredKey, params]
  );
  const name = part && partName(part, params.compartments);
  return (
    <div
      ref={tag}
      aria-hidden="true"
      className={`pointer-events-none absolute left-0 top-0 z-30 whitespace-nowrap rounded-md border border-stroke-subtle bg-surface-elevated px-2 py-1 text-label text-content shadow-md ${
        name ? '' : 'invisible'
      }`}
    >
      {name && t(name.key, name.params)}
    </div>
  );
}
