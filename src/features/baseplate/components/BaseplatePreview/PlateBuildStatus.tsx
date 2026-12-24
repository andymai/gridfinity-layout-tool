import { useTranslation } from '@/i18n';

interface PlateBuildStatusProps {
  readonly text: string;
  readonly elapsedSec: number | null;
  /** At the bottom left, beside the tools. */
  readonly docked?: boolean;
}

export function PlateBuildStatus({ text, elapsedSec, docked = false }: PlateBuildStatusProps) {
  const t = useTranslation();
  return (
    <div
      role="status"
      aria-live="polite"
      className={
        docked
          ? 'flex items-center gap-2 rounded-md bg-surface-elevated/80 px-2 py-1 text-label'
          : 'pointer-events-auto flex items-center gap-2.5 rounded-lg border border-stroke-subtle bg-surface-elevated/95 px-3 py-2 font-mono text-xs shadow-lg backdrop-blur-sm'
      }
    >
      <svg
        className="h-4 w-4 shrink-0 text-accent animate-spin motion-reduce:animate-none"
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
      <span className="text-content-secondary">
        {text}
        {elapsedSec !== null && elapsedSec >= 3 && (
          <span className="ml-1.5 text-content-tertiary">
            {t('baseplate.elapsed', { seconds: elapsedSec })}
          </span>
        )}
      </span>
    </div>
  );
}
