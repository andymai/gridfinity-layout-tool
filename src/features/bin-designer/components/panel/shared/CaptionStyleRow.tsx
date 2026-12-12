import type { ReactNode } from 'react';
import { Button } from '@/design-system';
import { useTranslation } from '@/i18n';
import { MoreDisclosure } from '@/shared/components/MoreDisclosure';
import type { TextAnchor, TextMode, TextStyleOverride } from '@/features/bin-designer/types';
import { hasOwnTextStyle } from '@/features/bin-designer/types';

interface CaptionStyleRowProps {
  /** The caption's own style layer: `allWallsStyle`, `lidStyle` or `floorStyle`. */
  readonly layer: TextStyleOverride | undefined;
  /** The caption's resolved finish and position, shown while it has a layer. */
  readonly finish: TextMode;
  readonly anchor: TextAnchor;
  /** Drops the whole layer, so the caption follows the shared look again. */
  readonly onReset: () => void;
  readonly children: ReactNode;
}

export function CaptionStyleRow({
  layer,
  finish,
  anchor,
  onReset,
  children,
}: CaptionStyleRowProps) {
  const t = useTranslation();
  const own = hasOwnTextStyle(layer);
  const label = own
    ? t('binDesigner.captionStyle.summary', {
        finish: t(`binDesigner.textMode.${finish}`),
        position: t(`binDesigner.type.anchor.${anchor}`),
      })
    : t('binDesigner.captionStyle.shared');

  return (
    <MoreDisclosure label={label}>
      {children}
      {own && (
        <Button variant="secondary" size="sm" onClick={onReset}>
          {t('common.reset')}
        </Button>
      )}
    </MoreDisclosure>
  );
}
