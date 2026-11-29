import { Button } from '@/design-system';
import { useTranslation } from '@/i18n';
import { useAskAiPrefs } from '../../store/askAiPrefs';
import type { AskAiMode } from '../../utils/askAiMode';

export interface AskAiEmptyProps {
  /** The tool on screen, which picks the heading and the starters. */
  readonly mode: AskAiMode;
  /** Asks a starter question in the reader's language. */
  readonly onStart: (question: string) => void;
  readonly disabled?: boolean;
}

const STROKE = {
  fill: 'none',
  stroke: 'currentColor',
  strokeWidth: 1.6,
  strokeLinecap: 'round',
  strokeLinejoin: 'round',
} as const;

interface Starter {
  readonly key: string;
  readonly paths: readonly string[];
}

const PLUS_BOX = ['M2.5 2.5h11v11h-11z', 'M8 5.5v5M5.5 8h5'];
const SEARCH = ['M7 3a4 4 0 1 0 0 8 4 4 0 0 0 0-8z', 'M10 10l3.5 3.5'];
const PRINTER = ['M4.5 6V2.5h7V6', 'M2.5 6h11v5h-11z', 'M4.5 9.5h7v4h-7z'];
const SCOOP = ['M2.5 4.5v6a3 3 0 0 0 3 3h5a3 3 0 0 0 3-3v-6', 'M2.5 4.5h11'];
const GRID = ['M2.5 2.5h11v11h-11z', 'M8 2.5v11M2.5 8h11'];
const MAGNET = ['M4 2.5v5.5a4 4 0 0 0 8 0V2.5', 'M4 5h2.5M9.5 5H12'];

// Each tool's starters, with the glyph of what each does. They ask only what
// Ask AI can answer there today: the docs, the reads of the reader's data,
// and the calculators.
const CHECK = ['M3 8.5l3 3 7-7'];
const STARTERS: Record<AskAiMode, readonly Starter[]> = {
  layout: [
    { key: 'askAi.starter.add', paths: PLUS_BOX },
    { key: 'askAi.starter.room', paths: SEARCH },
    { key: 'askAi.starter.printBed', paths: PRINTER },
  ],
  designer: [
    { key: 'askAi.starter.designer.tall', paths: PRINTER },
    { key: 'askAi.starter.designer.scoop', paths: SCOOP },
    { key: 'askAi.starter.designer.review', paths: CHECK },
  ],
  baseplate: [
    { key: 'askAi.starter.baseplate.split', paths: GRID },
    { key: 'askAi.starter.baseplate.magnets', paths: MAGNET },
    { key: 'askAi.starter.baseplate.fits', paths: CHECK },
  ],
};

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

/** A new chat: what Ask AI does here, and three questions to start from. */
export function AskAiEmpty({ mode, onStart, disabled }: AskAiEmptyProps) {
  const t = useTranslation();
  const readsAlways = useAskAiPrefs((s) => s.readsAlways);
  return (
    <div className="flex flex-col px-1 pt-6">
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
      <ul className="mt-2 flex flex-col gap-2">
        {STARTERS[mode].map(({ key, paths }) => (
          <li key={key}>
            <Button
              variant="secondary"
              fullWidth
              disabled={disabled}
              className="h-auto min-h-12 justify-start gap-3 rounded-[10px] border-stroke-subtle bg-surface/50 px-3 py-2.5 text-left font-medium whitespace-normal text-content"
              onClick={() => onStart(t(key))}
            >
              <span className="inline-flex h-7 w-7 flex-none items-center justify-center rounded-[7px] bg-surface-elevated text-accent">
                <svg viewBox="0 0 16 16" className="h-3.5 w-3.5" {...STROKE} aria-hidden="true">
                  {paths.map((d) => (
                    <path key={d} d={d} />
                  ))}
                </svg>
              </span>
              {t(key)}
            </Button>
          </li>
        ))}
      </ul>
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
