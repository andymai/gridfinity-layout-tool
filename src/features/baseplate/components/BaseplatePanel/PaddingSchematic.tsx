import { useCallback, useState } from 'react';
import { useTranslation } from '@/i18n';
import { PaddingStepper } from '../PaddingStepper';
import { PaddingAnchor } from '../PaddingAnchor';
import type { StoredBaseplateParams, PaddingAnchor as PaddingAnchorValue } from '@/core/types';
import { mm } from '@/core/types';
import { computeAnchoredPaddings } from '@/shared/utils/computeAnchoredPaddings';
import { HelpTargetMarker } from '@/shared/help/HelpTargetMarker';
import type { PlateSide } from '../../utils/plateParts';
import { PADDING } from '../../utils/plateParts';
import { PLATE_CONTROL, paddingControl } from './plateControls';

const LABELS: Readonly<Record<PlateSide, string>> = {
  left: 'baseplate.paddingLeft',
  right: 'baseplate.paddingRight',
  front: 'baseplate.paddingFront',
  back: 'baseplate.paddingBack',
};

interface PaddingSchematicProps {
  readonly baseplateParams: StoredBaseplateParams;
  readonly updateParam: <K extends keyof StoredBaseplateParams>(
    key: K,
    value: StoredBaseplateParams[K]
  ) => void;
  readonly updateParams: (patch: Partial<StoredBaseplateParams>) => void;
}

export function PaddingSchematic({
  baseplateParams,
  updateParam,
  updateParams,
}: PaddingSchematicProps) {
  const t = useTranslation();
  const anchor = baseplateParams.paddingAnchor ?? 'custom';

  // The clamp flag must come from the redistribution result — checking
  // post-write state always reports `clamped: false` because clamped values
  // are stable under another anchor split.
  const [showClampWarning, setShowClampWarning] = useState(false);

  const handleAnchorChange = useCallback(
    (next: Exclude<PaddingAnchorValue, 'custom'>) => {
      const distributed = computeAnchoredPaddings(baseplateParams, next);
      setShowClampWarning(distributed.clamped);
      updateParams({
        paddingLeft: distributed.paddingLeft,
        paddingRight: distributed.paddingRight,
        paddingFront: distributed.paddingFront,
        paddingBack: distributed.paddingBack,
        paddingAnchor: next,
      });
    },
    [baseplateParams, updateParams]
  );

  const handlePaddingChange = useCallback(
    (key: (typeof PADDING)[PlateSide], value: number) => {
      setShowClampWarning(false);
      if (anchor === 'custom') {
        updateParam(key, mm(value));
      } else {
        updateParams({ [key]: mm(value), paddingAnchor: 'custom' });
      }
    },
    [anchor, updateParam, updateParams]
  );

  const stepper = (side: PlateSide, orientation: 'horizontal' | 'vertical') => (
    <HelpTargetMarker id={paddingControl(side)}>
      <div data-help-focus="">
        <PaddingStepper
          orientation={orientation}
          label={t(LABELS[side])}
          aria-label={t(LABELS[side])}
          value={baseplateParams[PADDING[side]]}
          onChange={(v) => handlePaddingChange(PADDING[side], v)}
        />
      </div>
    </HelpTargetMarker>
  );

  return (
    <HelpTargetMarker id={PLATE_CONTROL.padding} className="space-y-1">
      <div className="flex justify-center">{stepper('back', 'horizontal')}</div>

      <div className="flex items-stretch gap-1.5">
        {stepper('left', 'vertical')}
        <div className="flex flex-1 flex-col justify-center rounded-md border border-stroke-subtle bg-surface-secondary/50">
          <div className="flex-1">
            <PaddingAnchor
              value={anchor}
              onChange={handleAnchorChange}
              showClampWarning={showClampWarning}
            />
          </div>
          <div role="status" aria-live="polite" aria-atomic className="sr-only">
            {/* Non-breaking space (not '') keeps the row height without making the
                live region announce a blank update when the anchor leaves custom. */}
            {anchor === 'custom' ? t('baseplate.paddingAnchor.custom') : ' '}
          </div>
        </div>
        {stepper('right', 'vertical')}
      </div>

      <div className="flex justify-center">{stepper('front', 'horizontal')}</div>
    </HelpTargetMarker>
  );
}
