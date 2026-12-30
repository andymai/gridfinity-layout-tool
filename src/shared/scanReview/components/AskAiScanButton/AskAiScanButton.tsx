import { Button, Tooltip } from '@/design-system';
import { useTranslation } from '@/i18n';
import { useAskAiEntry } from '@/shared/askAi/askAiEntry';
import { ASK_AI_ICON_PATHS } from '@/shared/constants/iconPaths';
import type { ReviewedScan } from '../../reviewedScan';

export interface AskAiScanButtonProps {
  /** The scan on screen, read at the click. */
  readonly scan: () => ReviewedScan | null;
  /** Ask AI took the scan, so the dialog over Ask AI must close. */
  readonly onAsked: () => void;
  readonly disabled?: boolean;
  /** Why the button is off, when the reader can change that. */
  readonly waitsFor?: string;
  readonly size?: 'sm' | 'md';
}

export function AskAiScanButton({
  scan,
  onAsked,
  disabled = false,
  waitsFor,
  size = 'md',
}: AskAiScanButtonProps) {
  const t = useTranslation();
  const ask = useAskAiEntry((s) => s.ask);
  if (!ask) return null;
  return (
    <Tooltip content={waitsFor ?? ''} disabled={waitsFor === undefined}>
      <Button
        type="button"
        variant="ghost"
        size={size}
        disabled={disabled}
        aria-label={t('scan.askAi.label')}
        title={t('scan.askAi.label')}
        leftIcon={
          <svg viewBox="0 0 16 16" className="h-3.5 w-3.5" fill="currentColor" aria-hidden="true">
            {ASK_AI_ICON_PATHS.map((d) => (
              <path key={d} d={d} />
            ))}
          </svg>
        }
        onClick={() => {
          const reviewed = scan();
          if (!reviewed) return;
          ask({ way: 'scan', text: t('scan.askAi.question'), scan: reviewed });
          onAsked();
        }}
      >
        {t('askAi.title')}
      </Button>
    </Tooltip>
  );
}
