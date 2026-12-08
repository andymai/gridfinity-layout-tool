import { Button, cn } from '@/design-system';
import { useTranslation } from '@/i18n';
import { useAskAiEntry } from '@/shared/askAi/askAiEntry';
import { ASK_AI_ICON_PATHS } from '@/shared/constants/iconPaths';

export interface AskAiLinkProps {
  /** The text for the question field. The maker sends it. */
  readonly question: string;
  readonly className?: string;
}

export function AskAiLink({ question, className }: AskAiLinkProps) {
  const t = useTranslation();
  const ask = useAskAiEntry((s) => s.ask);
  if (!ask) return null;
  return (
    <Button
      type="button"
      variant="ghost"
      size="sm"
      touchTarget={false}
      leftIcon={
        <svg viewBox="0 0 16 16" className="h-3 w-3" fill="currentColor" aria-hidden="true">
          {ASK_AI_ICON_PATHS.map((d) => (
            <path key={d} d={d} />
          ))}
        </svg>
      }
      className={cn('h-6 shrink-0 gap-1 px-1.5 text-label', className)}
      onClick={() => ask({ way: 'warning', text: question })}
    >
      {t('askAi.title')}
    </Button>
  );
}
