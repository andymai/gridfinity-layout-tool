import type { StarterId } from '@/agent/contract/askFacts';
import { Button, cn } from '@/design-system';
import { useTranslation } from '@/i18n';
import { trackAskAiDocsOpened } from '@/shared/analytics/posthog/events';
import type { AskAiAdapter } from '../../adapter';
import { useStarters } from '../../hooks/useStarters';
import { useAskAiPrefs } from '../../store/askAiPrefs';
import type { AskAiMode } from '../../utils/askAiMode';
import { DOCS_LINKS, SHOWN } from '@/features/ask-ai/utils/starters';

export interface AskAiEmptyProps {
  /** The tool on screen, which picks the heading and the starters. */
  readonly mode: AskAiMode;
  /** Says how the tool stands and what its checks find, which picks the starters that fit it. */
  readonly adapter?: AskAiAdapter | null;
  /** Asks a starter: its request in the reader's language, with its command in front if it has one. */
  readonly onStart: (question: string, starter: StarterId) => void;
  readonly disabled?: boolean;
}

const STROKE = {
  fill: 'none',
  stroke: 'currentColor',
  strokeWidth: 1.6,
  strokeLinecap: 'round',
  strokeLinejoin: 'round',
} as const;

const PLUS_BOX = ['M2.5 2.5h11v11h-11z', 'M8 5.5v5M5.5 8h5'];
const GRID = ['M2.5 2.5h11v11h-11z', 'M8 2.5v11M2.5 8h11'];
const ALERT = ['M8 2.6l5.9 10.3H2.1z', 'M8 6.7v2.8', 'M8 11.4v.1'];
const SPACING = ['M2.5 3v10M13.5 3v10', 'M6 6h4v4H6z'];
const WRENCH = [
  'M10.5 2.8a3 3 0 0 0-3.7 3.9L2.8 10.7l2.5 2.5 4-4a3 3 0 0 0 3.9-3.7l-2 2-1.9-.6-.6-1.9z',
];
const BOOK = [
  'M8 4.2C6.6 3.2 4.7 2.8 2.5 3v9.5c2.2-.2 4.1.2 5.5 1.2 1.4-1 3.3-1.4 5.5-1.2V3c-2.2-.2-4.1.2-5.5 1.2z',
  'M8 4.2v9.5',
];
const OUT = ['M6 3H3v10h10v-3', 'M9 3h4v4M13 3L7.5 8.5'];

const ICONS: Readonly<Record<StarterId, readonly string[]>> = {
  fix: ALERT,
  fixBin: ALERT,
  fixPlate: ALERT,
  fill: GRID,
  fillRest: GRID,
  add: PLUS_BOX,
  stash: ['M2.5 9.5v4h11v-4', 'M8 2.5v7M5.5 7l2.5 2.5L10.5 7'],
  plan: GRID,
  scoop: ['M2.5 4.5v6a3 3 0 0 0 3 3h5a3 3 0 0 0 3-3v-6', 'M2.5 4.5h11'],
  compartments: ['M2.5 3.5h11v9h-11z', 'M6.2 3.5v9M9.8 3.5v9'],
  labelTab: ['M2.5 4h7l4 4-4 4h-7z', 'M5.5 8h2'],
  toolSet: WRENCH,
  newBin: PLUS_BOX,
  pack: ['M2.5 5.5h8v8h-8z', 'M13.5 2.5l-3 3M10.5 3v2.5H13'],
  fingerAccess: ['M4 13.5V7a4 4 0 0 1 8 0v6.5', 'M6.5 7.5a1.5 1.5 0 0 1 3 0'],
  spacePockets: SPACING,
  looserFit: SPACING,
  joinPieces: ['M2.5 3.5h5v9h-5z', 'M7.5 6.5h2a1.5 1.5 0 0 1 0 3h-2', 'M10 3.5h3.5v9H10'],
  magnets: ['M4 2.5v5.5a4 4 0 0 0 8 0V2.5', 'M4 5h2.5M9.5 5H12'],
  eco: ['M3 13c0-6 4-9.5 10-10 .3 6-3 9.5-8 9', 'M3 13.5L8.5 7.5'],
};

const TILE =
  'inline-flex h-7 w-7 flex-none items-center justify-center rounded-[7px] bg-surface-elevated text-accent';
const ROW =
  'h-auto min-h-12 justify-start gap-3 rounded-[10px] border-stroke-subtle bg-surface/50 px-3 py-2.5 text-left font-medium whitespace-normal text-content';

function Icon({ paths, className }: { paths: readonly string[]; className: string }) {
  return (
    <svg viewBox="0 0 16 16" className={className} {...STROKE} aria-hidden="true">
      {paths.map((d) => (
        <path key={d} d={d} />
      ))}
    </svg>
  );
}

function EmptyRows() {
  return (
    <ul className="mt-2 flex flex-col gap-2" aria-hidden="true">
      {Array.from({ length: SHOWN }, (_, row) => (
        <li key={row}>
          <div
            className={cn(
              ROW,
              'flex w-full animate-pulse items-center border motion-reduce:animate-none'
            )}
          >
            <span className={TILE} />
          </div>
        </li>
      ))}
    </ul>
  );
}

const TITLES: Record<AskAiMode, string> = {
  layout: 'askAi.empty.layout.title',
  designer: 'askAi.empty.designer.title',
  baseplate: 'askAi.empty.baseplate.title',
};

const BODIES: Record<AskAiMode, string> = {
  layout: 'askAi.empty.layout.body',
  designer: 'askAi.empty.designer.body',
  baseplate: 'askAi.empty.baseplate.body',
};

/** A new chat: what Ask AI does here, changes to ask it for, and a page of the docs. */
export function AskAiEmpty({ mode, adapter = null, onStart, disabled }: AskAiEmptyProps) {
  const t = useTranslation();
  const { requests, docs, isChecking } = useStarters(mode, adapter);
  const readsAlways = useAskAiPrefs((s) => s.readsAlways);
  return (
    <div className="flex flex-col pt-6">
      <span className="inline-flex h-10 w-10 items-center justify-center rounded-xl bg-accent-muted text-accent">
        <svg viewBox="0 0 16 16" className="h-5 w-5" fill="currentColor" aria-hidden="true">
          <path d="M8 1.2l1.55 4.25L13.8 7 9.55 8.55 8 12.8 6.45 8.55 2.2 7l4.25-1.55z" />
          <path d="M13 10.5l.55 1.45L15 12.5l-1.45.55L13 14.5l-.55-1.45L11 12.5l1.45-.55z" />
        </svg>
      </span>
      <h3 className="mt-4 mb-1.5 text-lg leading-6 font-semibold tracking-[-0.015em] text-content">
        {t(TITLES[mode])}
      </h3>
      <p className="text-sm leading-5 text-content-secondary">{t(BODIES[mode])}</p>
      <p className="mt-6 text-micro font-semibold tracking-[0.06em] text-content-tertiary uppercase">
        {t('askAi.try')}
      </p>
      {isChecking ? (
        <EmptyRows />
      ) : (
        <ul className="mt-2 flex flex-col gap-2">
          {requests.map(({ id, key, count, command }) => {
            const text = t(key, count === undefined ? undefined : { count });
            return (
              <li key={id}>
                <Button
                  variant="secondary"
                  fullWidth
                  disabled={disabled}
                  className={ROW}
                  onClick={() => onStart(command ? `${command} ${text}` : text, id)}
                >
                  <span className={TILE}>
                    <Icon paths={ICONS[id]} className="h-3.5 w-3.5" />
                  </span>
                  {text}
                </Button>
              </li>
            );
          })}
          {docs.map((id) => (
            <li key={id}>
              <a
                className={cn(
                  ROW,
                  'flex w-full items-center border text-sm transition-colors hover:bg-surface-hover'
                )}
                href={DOCS_LINKS[id].href}
                target="_blank"
                rel="noopener noreferrer"
                onClick={() => trackAskAiDocsOpened(id, mode)}
              >
                <span className={TILE}>
                  <Icon paths={BOOK} className="h-3.5 w-3.5" />
                </span>
                <span className="min-w-0 flex-1">{t(DOCS_LINKS[id].key)}</span>
                <Icon paths={OUT} className="h-3.5 w-3.5 flex-none text-content-tertiary" />
              </a>
            </li>
          ))}
        </ul>
      )}
      <p className="mt-5 flex items-start gap-2 text-xs leading-4 text-content-tertiary">
        <svg
          viewBox="0 0 16 16"
          className="mt-px h-3.5 w-3.5 flex-none"
          {...STROKE}
          aria-hidden="true"
        >
          <path d="M4 7V5a4 4 0 0 1 8 0v2" />
          <path d="M3 7h10v6.5H3z" />
        </svg>
        <span>
          {readsAlways ? t('askAi.empty.readsAlways') : t('askAi.empty.readsAskAll')}
          {readsAlways && (
            <Button
              size="sm"
              variant="ghost"
              className="ml-1 h-auto px-1 py-0 text-xs text-accent"
              onClick={() => useAskAiPrefs.getState().askBeforeReads()}
            >
              {t('askAi.empty.askFirst')}
            </Button>
          )}
        </span>
      </p>
    </div>
  );
}
