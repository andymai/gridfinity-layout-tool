import { Button } from '@/design-system';
import type { Bin } from '@/core/types';
import { useTranslation } from '@/i18n';
import { useExtendToMargin } from '@/shared/hooks/useExtendToMargin';

interface ExtendAllEdgeBinsProps {
  selected: readonly Bin[];
  variant: 'desktop' | 'mobile';
}

/** Shows beside a selected edge bin, while another edge bin does not extend yet. */
export function ExtendAllEdgeBins({ selected, variant }: ExtendAllEdgeBinsProps) {
  const t = useTranslation();
  const { edgeBins, setExtended } = useExtendToMargin();
  const chosen = new Set(selected.map((bin) => bin.id));
  if (!edgeBins.some((bin) => chosen.has(bin.id))) return null;
  if (!edgeBins.some((bin) => !chosen.has(bin.id) && bin.extendToMargin !== true)) return null;

  return (
    <Button
      variant="secondary"
      type="button"
      onClick={() => setExtended(edgeBins, true)}
      className={`w-full ${variant === 'mobile' ? 'h-12' : ''}`}
    >
      {t('inspector.extendToMargin.all')}
    </Button>
  );
}
