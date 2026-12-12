import type { ReactNode } from 'react';
import { Button } from '@/design-system';
import { useTranslation } from '@/i18n';
import { MoreDisclosure } from '@/shared/components/MoreDisclosure';
import type { TextAnchor, TextMode, TextStyleOverride } from '@/features/bin-designer/types';
import { hasOwnTextStyle } from '@/features/bin-designer/types';

interface CaptionStyleRowProps {
  readonly layer: TextStyleOverride | undefined;
  readonly finish: TextMode;
  readonly anchor: TextAnchor;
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
