import { useTranslation } from '@/i18n';

interface PlateBuildStatusProps {
  readonly text: string;
  readonly elapsedSec: number | null;
}

export function PlateBuildStatus({ text, elapsedSec }: PlateBuildStatusProps) {
  const t = useTranslation();
  return (
    <div
      role="status"
      aria-live="polite"
      className="flex min-w-0 items-center gap-2 rounded-md bg-surface-elevated/80 px-2 py-1 text-label"
    >
      <svg
        className="h-3 w-3 shrink-0 text-content-secondary animate-spin motion-reduce:animate-none"
        viewBox="0 0 24 24"
        fill="none"
        aria-hidden="true"
      >
        <circle
          className="opacity-20"
          cx="12"
          cy="12"
          r="10"
          stroke="currentColor"
          strokeWidth="3"
        />
        <path
          className="opacity-80"
          fill="currentColor"
          d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z"
        />
      </svg>
      <span className="flex min-w-0 text-content-secondary">
        <span className="truncate">{text}</span>
        {elapsedSec !== null && elapsedSec >= 3 && (
          <span className="ml-1.5 shrink-0 text-content-tertiary">
            {t('baseplate.elapsed', { seconds: elapsedSec })}
          </span>
        )}
      </span>
    </div>
  );
}
