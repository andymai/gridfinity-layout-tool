import { useImperativeHandle, useRef } from 'react';
import type { RefObject } from 'react';
import { useDisplayedDesigner } from '@/features/bin-designer/store/displayedDesign';
import { partName } from '@/features/bin-designer/utils/partName';
import { useTranslation } from '@/i18n';
import { usePickableBin } from '../preview/PartPicker/usePickableBin';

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
  // The toolbar of the selected part has its name.
  const hoveredKey = useDisplayedDesigner(({ ui }) =>
    ui.hoveredPartKey === ui.selectedPartKey ? null : ui.hoveredPartKey
  );
  const bin = usePickableBin();
  const params = useDisplayedDesigner((s) => s.params);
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

  // The list of features lights parts too, with the pointer away from the view.
  const part = bin?.parts.find(({ key }) => key === hoveredKey);
  // A rename doesn't build the bin again, so the name is not that of the build.
  const isInDesign =
    part?.kind === 'cutout' && part.ids.every((id) => params.cutouts.some((c) => c.id === id));
  const name = bin && part && partName(part, isInDesign ? params : bin.params, t);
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
