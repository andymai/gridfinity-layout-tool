import { useState } from 'react';
import { AlertTriangleIcon, Button, Dialog, SegmentedControl } from '@/design-system';
import { CONSTRAINTS } from '@/core/constants';
import type { Bin } from '@/core/types';
import { useTranslation } from '@/i18n';
import type { TFunction } from '@/i18n';
import { STACK_MAX_BINS, STACK_MIN_BINS } from '../../../domain/steppedStack';
import type { StackLimit } from '../../../domain/steppedStack';
import { useSteppedStack } from '../../../hooks/useSteppedStack';
import { StackPreview } from './StackPreview';

export interface SteppedStackDialogProps {
  readonly bin: Bin;
  readonly onClose: () => void;
}

const COUNTS = Array.from({ length: STACK_MAX_BINS - STACK_MIN_BINS + 1 }, (_, i) =>
  String(STACK_MIN_BINS + i)
);

function limitText(limit: StackLimit, t: TFunction): string {
  switch (limit) {
    case 'noLip':
      return t('designLinking.steppedStack.limit.noLip');
    case 'occupied':
      return t('designLinking.steppedStack.limit.occupied');
    case 'depth':
      return t('designLinking.steppedStack.limit.depth');
    case 'turned':
      return t('designLinking.steppedStack.limit.turned');
    case 'compartments':
      return t('designLinking.steppedStack.limit.compartments');
    case 'height':
      return t('designLinking.steppedStack.limit.height');
    case 'layers':
      return t('designLinking.steppedStack.limit.layers', { max: CONSTRAINTS.LAYERS_MAX });
    case 'noRoom':
      return t('designLinking.steppedStack.limit.noRoom');
  }
}

export function SteppedStackDialog({ bin, onClose }: SteppedStackDialogProps) {
  const t = useTranslation();
  const { params, plan, isLoading, build } = useSteppedStack(bin);
  const [wanted, setWanted] = useState(STACK_MAX_BINS - 1);
  const [isBuilding, setIsBuilding] = useState(false);

  const most = (plan?.tiers.length ?? 0) + 1;
  const count = Math.min(wanted, most);
  const canBuild = most >= STACK_MIN_BINS;
  const tiers = plan?.tiers.slice(0, count - 1) ?? [];
  const limit = plan ? plan.limit : 'noRoom';
  const reason =
    params === null ? t('designLinking.toast.failedToLoad') : limit && limitText(limit, t);

  // A build that started adds its bins, so the dialog stays until it ends.
  const close = (): void => {
    if (!isBuilding) onClose();
  };

  const handleBuild = async (): Promise<void> => {
    setIsBuilding(true);
    const built = await build(count);
    if (built) onClose();
    else setIsBuilding(false);
  };

  return (
    <Dialog.Root open onClose={close} size="sm">
      <Dialog.Header title={t('designLinking.steppedStack.title')} showCloseButton={false} />
      <Dialog.Body>
        {!isLoading && (
          <div className="space-y-3">
            {canBuild && params && (
              <>
                <p className="text-sm text-content-secondary">
                  {t('designLinking.steppedStack.description')}
                </p>
                <StackPreview bins={[params, ...tiers.map((tier) => tier.params)]} />
                <div>
                  <span className="mb-1 block text-xs text-content-tertiary">
                    {t('designLinking.steppedStack.countLabel')}
                  </span>
                  <SegmentedControl
                    value={String(count)}
                    onChange={(value: string) => setWanted(Number(value))}
                    options={COUNTS.map((value) => ({
                      value,
                      label: value,
                      disabled: Number(value) > most,
                    }))}
                    aria-label={t('designLinking.steppedStack.countLabel')}
                  />
                </div>
              </>
            )}
            {reason !== null && <p className="text-sm text-content-secondary">{reason}</p>}
            {tiers.some((tier) => tier.canTip) && (
              <div className="flex items-start gap-2 text-sm text-content-secondary">
                <AlertTriangleIcon size="sm" className="mt-0.5 shrink-0 text-warning" />
                <span>{t('designLinking.steppedStack.canTip')}</span>
              </div>
            )}
          </div>
        )}
      </Dialog.Body>
      <Dialog.Footer>
        <Button variant="ghost" onClick={close} disabled={isBuilding}>
          {canBuild ? t('common.cancel') : t('common.dismiss')}
        </Button>
        {canBuild && (
          <Button
            variant="primary"
            onClick={() => void handleBuild()}
            disabled={isBuilding}
            loading={isBuilding}
          >
            {t('designLinking.steppedStack.confirm')}
          </Button>
        )}
      </Dialog.Footer>
    </Dialog.Root>
  );
}
