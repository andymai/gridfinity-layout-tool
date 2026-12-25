import type { Bin } from '@/core/types';
import { useTranslation } from '@/i18n';
import { FeatureToggle } from '@/shared/components/FeatureToggle';
import { useExtendToMargin } from '@/shared/hooks/useExtendToMargin';

interface ExtendSelectionToggleProps {
  selected: readonly Bin[];
  variant: 'desktop' | 'mobile';
}

export function ExtendSelectionToggle({ selected, variant }: ExtendSelectionToggleProps) {
  const t = useTranslation();
  const { edgeBins, setExtended } = useExtendToMargin();
  const chosen = new Set(selected.map((bin) => bin.id));
  const targets = edgeBins.filter((bin) => chosen.has(bin.id));
  if (targets.length === 0) return null;
  const allExtend = targets.every((bin) => bin.extendToMargin === true);

  return (
    <div>
      <FeatureToggle
        variant={variant}
        label={t('inspector.extendToMargin')}
        checked={allExtend}
        onChange={() => setExtended(targets, !allExtend)}
      />
      <p className="mt-1 px-2 text-micro leading-snug text-content-tertiary">
        {targets.length === selected.length
          ? t('inspector.extendToMargin.hint')
          : t('inspector.extendToMargin.someSelected')}
      </p>
    </div>
  );
}
