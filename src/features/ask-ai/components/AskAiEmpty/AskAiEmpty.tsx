import { Button } from '@/design-system';
import { useTranslation } from '@/i18n';
import type { AskAiSituation } from '../../adapter';
import { useAskAiPrefs } from '../../store/askAiPrefs';
import type { AskAiMode } from '../../utils/askAiMode';

export interface AskAiEmptyProps {
  /** The tool on screen, which picks the heading and the starters. */
  readonly mode: AskAiMode;
  /** How the tool stands, which picks the starters that fit it. */
  readonly situation?: AskAiSituation;
  /** Asks a starter: its question in the reader's language, or the command that it runs. */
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
  /** What the starter sends in place of its text: a command, with the text as its words or alone. */
  readonly send?: (text: string) => string;
}

const PLUS_BOX = ['M2.5 2.5h11v11h-11z', 'M8 5.5v5M5.5 8h5'];
const SEARCH = ['M7 3a4 4 0 1 0 0 8 4 4 0 0 0 0-8z', 'M10 10l3.5 3.5'];
const PRINTER = ['M4.5 6V2.5h7V6', 'M2.5 6h11v5h-11z', 'M4.5 9.5h7v4h-7z'];
const SCOOP = ['M2.5 4.5v6a3 3 0 0 0 3 3h5a3 3 0 0 0 3-3v-6', 'M2.5 4.5h11'];
const GRID = ['M2.5 2.5h11v11h-11z', 'M8 2.5v11M2.5 8h11'];
const MAGNET = ['M4 2.5v5.5a4 4 0 0 0 8 0V2.5', 'M4 5h2.5M9.5 5H12'];

const CHECK = ['M3 8.5l3 3 7-7'];
const RULER = ['M2.5 10.5l8-8 3 3-8 8z', 'M5.5 7.5l1.5 1.5M7.5 5.5l1.5 1.5'];
const TRAY = ['M2.5 9.5v4h11v-4', 'M8 2.5v7M5.5 7l2.5 2.5L10.5 7'];
const CAMERA = ['M2.5 5h2.5l1-1.5h4l1 1.5h2.5v7.5h-11z', 'M8 7a2 2 0 1 0 0 4 2 2 0 0 0 0-4z'];
const ALERT = ['M8 2.6l5.9 10.3H2.1z', 'M8 6.7v2.8', 'M8 11.4v.1'];

const runCheck = (): string => '/check';

const ADD: Starter = { key: 'askAi.starter.add', paths: PLUS_BOX };
const ROOM: Starter = { key: 'askAi.starter.room', paths: SEARCH };
const PRINT_BED: Starter = { key: 'askAi.starter.printBed', paths: PRINTER };
const DRAWER_FIT: Starter = { key: 'askAi.starter.drawerFit', paths: RULER };
const LAYOUT_CHECK: Starter = { key: 'askAi.starter.check', paths: CHECK, send: runCheck };
const TALL: Starter = { key: 'askAi.starter.designer.tall', paths: PRINTER };
const SCOOP_HOW: Starter = { key: 'askAi.starter.designer.scoop', paths: SCOOP };
const TRACE: Starter = { key: 'askAi.starter.designer.trace', paths: CAMERA };
const BIN_CHECK: Starter = {
  key: 'askAi.starter.designer.review',
  paths: CHECK,
  send: runCheck,
};
const SPLIT: Starter = { key: 'askAi.starter.baseplate.split', paths: GRID };
const MAGNETS: Starter = { key: 'askAi.starter.baseplate.magnets', paths: MAGNET };
const JOIN: Starter = { key: 'askAi.starter.baseplate.join', paths: GRID };

// Each tool's starters for each way that it can stand, with the glyph of what
// each does. A set holds one starter for when something is wrong. A starter
// for the tool's own checks runs /check: free text could report a clean
// result that the checks do not give. So a tool with nothing to check
// (`other`) gets no such starter. The one for /arrange keeps its text, which
// tells the command what arrangement to make.
const STARTERS: Record<
  AskAiMode,
  { readonly default: readonly Starter[] } & Partial<Record<AskAiSituation, readonly Starter[]>>
> = {
  layout: {
    default: [ADD, ROOM, LAYOUT_CHECK],
    other: [ROOM, PRINT_BED, DRAWER_FIT],
    empty: [{ key: 'askAi.starter.fill', paths: PLUS_BOX }, PRINT_BED, DRAWER_FIT],
    stash: [{ key: 'askAi.starter.stash', paths: TRAY }, ROOM, LAYOUT_CHECK],
  },
  designer: {
    default: [TALL, SCOOP_HOW, BIN_CHECK],
    other: [TALL, SCOOP_HOW, TRACE],
    pockets: [
      { key: 'askAi.starter.designer.arrange', paths: GRID, send: (text) => `/arrange ${text}` },
      TRACE,
      BIN_CHECK,
    ],
    failed: [{ key: 'askAi.problem.binBuild', paths: ALERT }, BIN_CHECK, TALL],
  },
  baseplate: {
    default: [
      SPLIT,
      MAGNETS,
      { key: 'askAi.starter.baseplate.fits', paths: CHECK, send: runCheck },
    ],
    other: [SPLIT, MAGNETS, JOIN],
    split: [JOIN, MAGNETS, { key: 'askAi.starter.baseplate.check', paths: CHECK, send: runCheck }],
    failed: [{ key: 'askAi.problem.plateBuild', paths: ALERT }, SPLIT, MAGNETS],
  },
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
export function AskAiEmpty({ mode, situation = 'default', onStart, disabled }: AskAiEmptyProps) {
  const t = useTranslation();
  const starters = STARTERS[mode][situation] ?? STARTERS[mode].default;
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
        {starters.map(({ key, paths, send }) => (
          <li key={key}>
            <Button
              variant="secondary"
              fullWidth
              disabled={disabled}
              className="h-auto min-h-12 justify-start gap-3 rounded-[10px] border-stroke-subtle bg-surface/50 px-3 py-2.5 text-left font-medium whitespace-normal text-content"
              onClick={() => onStart(send ? send(t(key)) : t(key))}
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
