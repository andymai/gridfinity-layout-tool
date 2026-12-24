import { Button } from '@/design-system';
import { useTranslation } from '@/i18n';

export function DoneButton({ onClick }: { readonly onClick: () => void }) {
  const t = useTranslation();
  return (
    <Button
      size="sm"
      variant="primary"
      touchTarget={false}
      className="h-7 px-3 text-label pointer-coarse:min-h-[44px]"
      onClick={onClick}
    >
      {t('common.done')}
    </Button>
  );
}
