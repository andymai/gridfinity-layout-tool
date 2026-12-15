import type { Bin } from '@/core/types';
import { Button } from '@/design-system';
import { PencilIcon } from '@/design-system/Icon';
import { useTranslation } from '@/i18n';
import { useResponsive } from '@/shared/hooks';
import { useBinLinking, useLinkedDesign } from '../../hooks';

// Grows the press area to 44 px on touch without growing the chip over the bin's label.
const TOUCH_HIT_AREA = "before:absolute before:-inset-2.5 before:content-['']";

export interface BinDesignButtonProps {
  readonly bin: Bin;
}

export function BinDesignButton({ bin }: BinDesignButtonProps) {
  const t = useTranslation();
  const { isTouchDevice } = useResponsive();
  const { linkedDesign } = useLinkedDesign(bin.linkedDesignId);
  const { editLinkedDesign, createDesignFromBin } = useBinLinking();
  const label = t(
    linkedDesign ? 'designLinking.inspector.editDesign' : 'designLinking.inspector.designThisBin'
  );

  return (
    <Button
      variant="primary"
      size="sm"
      iconOnly
      touchTarget={false}
      aria-label={label}
      title={label}
      className={`relative rounded-full shadow-md ${isTouchDevice ? TOUCH_HIT_AREA : ''}`}
      // The grid would read the press as a draw or a deselect.
      onPointerDown={(e) => e.stopPropagation()}
      onClick={() =>
        linkedDesign ? editLinkedDesign(linkedDesign.id, bin.id) : createDesignFromBin(bin.id)
      }
    >
      <PencilIcon size="xs" />
    </Button>
  );
}
