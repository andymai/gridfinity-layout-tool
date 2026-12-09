/**
 * Compact status label reflecting the current save state.
 * Returns null when status is 'idle', unless `hold` keeps its room.
 */

import { useTranslation } from '@/i18n';
import type { SaveStatus } from '@/shared/types/saveStatus';

/** CSS class for each save status */
const SAVE_STATUS_CLASSES: Record<Exclude<SaveStatus, 'idle'>, string> = {
  saving: 'text-content-tertiary',
  saved: 'text-content-secondary animate-fade-in',
  error: 'text-red-400',
};

const STATUS_TEXT_KEY = {
  saving: 'header.saving',
  saved: 'header.saved',
  error: 'header.saveFailed',
} as const;
const STATES = ['saving', 'saved', 'error'] as const;

export function SaveStatusIndicator({
  status,
  compact,
  hold,
}: {
  status: SaveStatus;
  compact?: boolean;
  /**
   * Keeps the room of the widest status, also while idle, so a header that
   * fits its controls to the room that is left does not move at each save.
   */
  hold?: boolean;
}) {
  const t = useTranslation();
  // A held box is room that the header never gets back, so it is tight while the icon stands alone.
  const pad = compact
    ? 'px-0.5 py-0.5'
    : hold
      ? 'px-1 py-1 mr-1 min-[1680px]:px-2 min-[1680px]:mr-2'
      : 'px-2 py-1 mr-2';
  const box = `flex items-center gap-1.5 ${pad} text-label`;
  const shown =
    status === 'idle' ? null : <StatusLine status={status} compact={compact} box={box} />;
  if (!hold) return shown;

  return (
    <div className="grid justify-items-end [&>*]:col-start-1 [&>*]:row-start-1">
      {STATES.map((state) => (
        <div key={state} aria-hidden="true" className={`${box} invisible`}>
          <span className="h-3 w-3" />
          {/* The label comes from CSS, so the page holds each status text one time only. */}
          {!compact && (
            <span
              className="hidden min-[1680px]:inline before:content-[attr(data-label)]"
              data-label={t(STATUS_TEXT_KEY[state])}
            />
          )}
        </div>
      ))}
      {shown}
    </div>
  );
}

function StatusLine({
  status,
  compact,
  box,
}: {
  status: Exclude<SaveStatus, 'idle'>;
  compact?: boolean;
  box: string;
}) {
  const t = useTranslation();
  return (
    <div className={`${box} ${SAVE_STATUS_CLASSES[status]}`} aria-live="polite" role="status">
      {status === 'saving' && (
        <svg
          className="w-3 h-3 animate-spin motion-reduce:animate-none"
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
            className="opacity-70"
            fill="currentColor"
            d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z"
          />
        </svg>
      )}
      {status === 'saved' && (
        <svg
          className="w-3 h-3 text-success"
          fill="none"
          viewBox="0 0 24 24"
          stroke="currentColor"
          aria-hidden="true"
        >
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M5 13l4 4L19 7" />
        </svg>
      )}
      {status === 'error' && (
        <svg
          className="w-3 h-3"
          fill="none"
          viewBox="0 0 24 24"
          stroke="currentColor"
          aria-hidden="true"
        >
          <path
            strokeLinecap="round"
            strokeLinejoin="round"
            strokeWidth={2.5}
            d="M6 18L18 6M6 6l12 12"
          />
        </svg>
      )}
      {/* On a narrower screen the icon stands alone, but screen readers still hear the status. */}
      {!compact && (
        <span className="sr-only min-[1680px]:not-sr-only">{t(STATUS_TEXT_KEY[status])}</span>
      )}
    </div>
  );
}
