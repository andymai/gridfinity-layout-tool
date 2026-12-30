/**
 * Socket-mode controls for one cutout's label: plate width, hardware icon and
 * orientation, plus the reason the board will carry no socket here.
 *
 * Every width offered comes from the shared socket plan, so the picker can
 * never propose a plate the pocket would reject, and when the plan drops this
 * cutout the controls say which of the four reasons applied rather than going
 * quietly inert.
 */

import { SegmentedControl } from '@/design-system';
import { useTranslation } from '@/i18n';
import { LabelIconPicker } from '../panel/LabelIconPicker';
import type { Cutout } from '@/features/bin-designer/types';
import { isLabelPlateWidthU } from '@/shared/constants/labelPlates';
import type { LabelPlateWidthU } from '@/shared/constants/labelPlates';
import { MAX_CUTOUT_LABEL_SOCKETS } from '@/features/bin-designer/hooks/useCutoutSocketPlan';
import { isCutoutSocketVertical } from '@/shared/utils/cutoutLabelSocketPlan';
import type { CutoutSocketPlanView } from '@/features/bin-designer/hooks/useCutoutSocketPlan';

interface CutoutSocketControlsProps {
  readonly cutout: Cutout;
  readonly plan: CutoutSocketPlanView;
  readonly disabled: boolean;
  readonly onUpdate: (patch: Partial<Cutout>) => void;
}

type PlateOrientation = 'horizontal' | 'vertical';

type PlateWidthChoice = 'auto' | `${LabelPlateWidthU}`;

const ORIENTATION_ANGLE: Record<PlateOrientation, number> = { horizontal: 0, vertical: 90 };

/** Display name for the picker's accessible label. */
function cutoutOwnerName(cutout: Cutout): string {
  const name = cutout.name?.trim();
  if (name) return name;
  const label = cutout.label.trim();
  return label !== '' ? label : cutout.shape;
}

export function CutoutSocketControls({
  cutout,
  plan,
  disabled,
  onUpdate,
}: CutoutSocketControlsProps) {
  const t = useTranslation();
  const socket = plan.byCutoutId.get(cutout.id);
  const skipReason = plan.skippedByCutoutId.get(cutout.id);
  // Read through the planner's own predicate rather than re-deriving it: the
  // toggle must show the orientation the pocket was actually cut at.
  const vertical = isCutoutSocketVertical(cutout);

  // Compares the stored angle, because 30 degrees also shows as horizontal and
  // a click there squares it up.
  const setOrientation = (orientation: PlateOrientation): void => {
    const textAngle = ORIENTATION_ANGLE[orientation];
    if (textAngle !== (cutout.textAngle ?? 0)) onUpdate({ textAngle });
  };

  const orientationGroup = (
    <SegmentedControl<PlateOrientation>
      // A choice can move the row between the two returns below. The key keeps
      // it mounted, so the focus stays and the next arrow key goes to the row.
      key="orientation"
      size="compact"
      fullWidth
      aria-label={t('binDesigner.cutoutSocket.orientation')}
      options={[
        { value: 'horizontal', label: t('binDesigner.cutoutSocket.horizontal'), disabled },
        { value: 'vertical', label: t('binDesigner.cutoutSocket.vertical'), disabled },
      ]}
      value={vertical ? 'vertical' : 'horizontal'}
      onChange={setOrientation}
      onReselect={setOrientation}
    />
  );

  if (!socket) {
    // The no-room message advises trying the other orientation, so the one
    // control that can unblock the plan has to stay mounted with it. The other
    // refusals are not orientation's to fix and keep the bare warning.
    return (
      <div className="space-y-2">
        <p role="status" className="text-micro text-warning">
          {skipReason === 'centerAnchor'
            ? t('binDesigner.cutoutSocket.blockedCenterAnchor')
            : skipReason === 'tooShallow'
              ? t('binDesigner.cutoutSocket.blockedTooShallow')
              : skipReason === 'capped'
                ? t('binDesigner.cutoutSocket.blockedCapped', { max: MAX_CUTOUT_LABEL_SOCKETS })
                : t('binDesigner.cutoutSocket.blockedNoRoom')}
        </p>
        {(skipReason === 'noRoom' || skipReason === undefined) && orientationGroup}
      </div>
    );
  }

  const override = cutout.labelPlateWidthU;
  const pinned = isLabelPlateWidthU(override) && socket.fittingWidthsU.includes(override);

  // Compares the stored width, because Auto also shows while a width that no
  // longer fits is stored, and a click there clears it.
  const setWidth = (choice: PlateWidthChoice): void => {
    const labelPlateWidthU = socket.fittingWidthsU.find((u) => choice === `${u}`);
    if (labelPlateWidthU !== override) onUpdate({ labelPlateWidthU });
  };

  return (
    <div className="space-y-2">
      <div className="space-y-1">
        <span className="text-micro text-content-tertiary">
          {t('binDesigner.cutoutSocket.width')}
        </span>
        <SegmentedControl<PlateWidthChoice>
          size="compact"
          fullWidth
          aria-label={t('binDesigner.cutoutSocket.width')}
          options={[
            {
              value: 'auto',
              label: t('binDesigner.cutoutSocket.widthAuto', { u: socket.widthU }),
              disabled,
            },
            ...socket.fittingWidthsU.map((u) => ({
              value: `${u}` as const,
              label: t('binDesigner.cutoutSocket.widthU', { u }),
              disabled,
            })),
          ]}
          value={pinned ? `${override}` : 'auto'}
          onChange={setWidth}
          onReselect={setWidth}
        />
      </div>

      <div className="flex items-center gap-2">
        <span className="text-micro text-content-tertiary">
          {t('binDesigner.cutoutSocket.icon')}
        </span>
        <LabelIconPicker
          value={cutout.labelIcon ?? null}
          onChange={(icon) => onUpdate({ labelIcon: icon ?? undefined })}
          ownerName={cutoutOwnerName(cutout)}
        />
      </div>

      {orientationGroup}
    </div>
  );
}
