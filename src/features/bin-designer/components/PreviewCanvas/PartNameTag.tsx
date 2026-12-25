import type { RefObject } from 'react';
import { useDisplayedDesigner } from '@/features/bin-designer/store/displayedDesign';
import { partName } from '@/features/bin-designer/utils/partName';
import { useTranslation } from '@/i18n';
import type { NameTagHandle } from '@/shared/components/preview/parts/NameTag';
import { NameTag } from '@/shared/components/preview/parts/NameTag';
import { usePickableBin } from '../preview/PartPicker/usePickableBin';

/** The name of the part under the pointer, beside the pointer. */
export function PartNameTag({
  handle,
  inPieces,
}: {
  readonly handle: RefObject<NameTagHandle | null>;
  /** The bin shows as the pieces that it prints in. */
  readonly inPieces: boolean;
}) {
  const t = useTranslation();
  // The toolbar of the selected part has its name.
  const hoveredKey = useDisplayedDesigner(({ ui }) =>
    ui.hoveredPartKey === ui.selectedPartKey ? null : ui.hoveredPartKey
  );
  const bin = usePickableBin(inPieces);
  const params = useDisplayedDesigner((s) => s.params);
  // The list of features lights parts too, with the pointer away from the view.
  const part = bin?.parts.find(({ key }) => key === hoveredKey);
  // A rename doesn't build the bin again, so the name is not that of the build.
  const isInDesign =
    part?.kind === 'cutout' && part.ids.every((id) => params.cutouts.some((c) => c.id === id));
  const name = bin && part && partName(part, isInDesign ? params : bin.params, t);
  return <NameTag handle={handle} name={name} />;
}
