import { useEffect, useId, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { useShallow } from 'zustand/react/shallow';
import type { PreparedCall, ReaderRequest, RequestAnswer } from '@/agent/client/session';
import { proposeChangesInput } from '@/agent/contract';
import { useLayoutStore } from '@/core/store';
import { Button, cn } from '@/design-system';
import { useLocale, useTranslation } from '@/i18n';
import type { TFunction } from '@/i18n';
import { useAskAiDecisions } from '../../store/askAiDecisions';
import { readsAllowed, useAskAiPrefs } from '../../store/askAiPrefs';
import { changeGroups } from '../../utils/changeGroups';
import type { ChangeGroup } from '../../utils/changeGroups';
import { previewChanges } from '../../utils/changePreview';
import { unitList } from '../../utils/listFormat';
import type { ChangeCallData } from '../../utils/browserCalls';
import { AskAiDrawerMap } from '../AskAiDrawerMap';

export interface AskAiRequestCardProps {
  readonly request: ReaderRequest;
  readonly onAnswer: (answer: RequestAnswer) => void;
  /**
   * The layout editor is on screen. A layout change applies only there: in a
   * shared room, only the editor's provider writes edits that the room keeps.
   */
  readonly inLayout?: boolean;
}

const PRIVACY_LINK = '/docs/introduction/your-data#ask-ai';

const layoutOf = (call: PreparedCall): string | null =>
  (call.data as ChangeCallData | null)?.layoutId ?? null;

const STROKE = {
  fill: 'none',
  stroke: 'currentColor',
  strokeLinecap: 'round',
  strokeLinejoin: 'round',
} as const;

function Glyph({
  paths,
  className,
}: {
  readonly paths: readonly string[];
  readonly className?: string;
}) {
  return (
    <svg
      viewBox="0 0 16 16"
      className={cn('h-3 w-3', className)}
      {...STROKE}
      strokeWidth={2}
      aria-hidden="true"
    >
      {paths.map((d) => (
        <path key={d} d={d} />
      ))}
    </svg>
  );
}

// One glyph and tone for each kind of change, so a row reads before its words do.
const KIND_GLYPHS: Record<ChangeGroup['kind'], { paths: string[]; tone: string }> = {
  add: { paths: ['M8 3v10M3 8h10'], tone: 'bg-success-muted text-success' },
  category: { paths: ['M8 3v10M3 8h10'], tone: 'bg-success-muted text-success' },
  layer: { paths: ['M8 3v10M3 8h10'], tone: 'bg-success-muted text-success' },
  move: {
    paths: ['M3 8h10M9.5 4.5L13 8l-3.5 3.5'],
    tone: 'bg-surface-elevated text-content-secondary',
  },
  update: {
    paths: ['M10.5 2.8l2.7 2.7-7.4 7.4H3.1v-2.7z'],
    tone: 'bg-surface-elevated text-content-secondary',
  },
  stash: {
    paths: ['M3 6.5h10v6.5H3zM5.5 2.5h5L13 6.5H3z'],
    tone: 'bg-surface-elevated text-content-secondary',
  },
  delete: { paths: ['M3 8h10'], tone: 'bg-error-muted text-error' },
};

function GroupRow({
  group,
  t,
  list,
}: {
  readonly group: ChangeGroup;
  readonly t: TFunction;
  readonly list: Intl.ListFormat;
}) {
  const glyph = KIND_GLYPHS[group.kind];
  let heading: ReactNode;
  let detail: ReactNode = null;
  switch (group.kind) {
    case 'add':
      heading = (
        <>
          <strong className="font-semibold text-content">
            {t('askAi.plan.bins', { count: group.count })}
          </strong>{' '}
          <span className="font-mono text-xs text-content-secondary">{group.size}</span>
          {group.details.length > 0 && (
            <span className="text-content-secondary"> · {list.format(group.details)}</span>
          )}
        </>
      );
      detail =
        group.names.length > 0 || group.contents.length > 0 ? (
          <>
            {group.names.length > 0 && <div>{list.format(group.names)}</div>}
            {group.contents.length > 0 && (
              <ul>
                {group.contents.map((bin, i) => (
                  <li key={i}>
                    {t('askAi.change.group.changedBin', { name: bin.name, values: bin.holds })}
                  </li>
                ))}
              </ul>
            )}
          </>
        ) : null;
      break;
    case 'category':
      heading = (
        <>
          <strong className="font-semibold text-content">
            {t('askAi.change.group.categories', { count: group.count })}
          </strong>{' '}
          {group.categories.map((category) => (
            <span
              key={category.name}
              className="mr-2 inline-flex items-center gap-1.5 text-content-secondary"
            >
              {category.color && (
                <span
                  aria-hidden="true"
                  className="h-2.5 w-2.5 rounded-[3px]"
                  style={{ backgroundColor: category.color }}
                />
              )}
              {category.name}
            </span>
          ))}
        </>
      );
      break;
    case 'layer':
      heading = (
        <strong className="font-semibold text-content">
          {t('askAi.change.group.layers', { count: group.count })}
        </strong>
      );
      break;
    case 'update':
      heading = (
        <strong className="font-semibold text-content">
          {t('askAi.change.group.changed', { count: group.count })}
        </strong>
      );
      detail = (
        <ul>
          {group.items.map((item, i) => (
            <li key={i}>
              {t('askAi.change.group.changedBin', { name: item.name, values: item.values })}
            </li>
          ))}
        </ul>
      );
      break;
    case 'move':
      heading = (
        <>
          <strong className="font-semibold text-content">
            {t('askAi.change.group.moved', { count: group.count })}
          </strong>
          {group.details.length > 0 && (
            <span className="text-content-secondary"> · {list.format(group.details)}</span>
          )}
        </>
      );
      detail = group.names.length > 0 ? list.format(group.names) : null;
      break;
    case 'stash':
    case 'delete': {
      const key =
        group.kind === 'stash' ? 'askAi.change.group.stashed' : 'askAi.change.group.deleted';
      heading = (
        <strong className="font-semibold text-content">{t(key, { count: group.count })}</strong>
      );
      detail = group.names.length > 0 ? list.format(group.names) : null;
      break;
    }
    default: {
      const _exhaustive: never = group;
      return _exhaustive;
    }
  }
  return (
    <li className="flex items-start gap-2.5 text-sm leading-5 text-content">
      <span
        className={cn(
          'mt-0 inline-flex h-5 w-5 flex-none items-center justify-center rounded-[5px]',
          glyph.tone
        )}
      >
        <Glyph paths={glyph.paths} />
      </span>
      <div className="min-w-0">
        <div>{heading}</div>
        {detail && <div className="text-content-secondary">{detail}</div>}
      </div>
    </li>
  );
}

function ChangeSection({ call }: { readonly call: PreparedCall }) {
  const t = useTranslation();
  const { locale } = useLocale();
  const { activeLayoutId, layout } = useLayoutStore(
    useShallow((s) => ({ activeLayoutId: s.activeLayoutId, layout: s.layout }))
  );
  const input = (call.data as ChangeCallData | null)?.input;
  const elsewhere = !call.unavailable && activeLayoutId !== layoutOf(call);
  // The layout can change while the card waits, so the preview follows it.
  const preview = useMemo(
    () =>
      previewChanges(
        activeLayoutId === null || elsewhere ? null : { id: activeLayoutId, layout },
        input,
        t,
        locale
      ),
    [activeLayoutId, elsewhere, layout, input, t, locale]
  );
  const groups = useMemo(() => {
    const parsed = proposeChangesInput.safeParse(input);
    if (!parsed.success || preview.kind !== 'preview') return [];
    return changeGroups(parsed.data, layout, preview.after, t, locale);
  }, [input, layout, preview, t, locale]);
  const list = useMemo(() => unitList(locale), [locale]);
  // Only added bins and categories: the dashed bins are new, not changed.
  const allNew = groups.every((group) => ['add', 'category', 'layer'].includes(group.kind));
  return (
    <>
      {preview.kind === 'preview' && (
        <div className="flex flex-col items-center gap-2 border-y border-stroke-subtle bg-surface px-3.5 pt-3 pb-2.5">
          <AskAiDrawerMap
            grid={preview.grid}
            bins={preview.bins}
            label={t('askAi.change.mapLabel')}
            tone="change"
            className="max-w-[300px]"
          />
          <div className="flex gap-4 text-micro text-content-tertiary" aria-hidden="true">
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-[2px] border-[1.5px] border-dashed border-accent bg-accent-muted" />
              {allNew ? t('askAi.change.legendNew') : t('askAi.change.legendChanged')}
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-[2px] bg-stroke-subtle" />
              {t('askAi.change.legendKept')}
            </span>
          </div>
        </div>
      )}
      <div className="space-y-2.5 px-3.5 py-3">
        {groups.length > 0 && (
          <ul className="space-y-2.5">
            {groups.map((group, i) => (
              <GroupRow key={`${group.kind}-${i}`} group={group} t={t} list={list} />
            ))}
          </ul>
        )}
        {preview.kind === 'refused' && (
          <p className="text-xs text-warning" role="status">
            {t('askAi.change.refused', { reason: preview.reason })}
          </p>
        )}
        {preview.kind === 'unavailable' && (
          <p className="text-xs text-content-secondary">
            {elsewhere ? t('askAi.change.otherLayout') : t('askAi.change.unavailable')}
          </p>
        )}
      </div>
    </>
  );
}

function changeState(changes: readonly PreparedCall[]): 'none' | 'ok' | 'blocked' {
  if (changes.length === 0) return 'none';
  return changes.every((call) => call.unavailable) ? 'blocked' : 'ok';
}

const reduceMotion = (): boolean =>
  typeof window.matchMedia === 'function' &&
  window.matchMedia('(prefers-reduced-motion: reduce)').matches;

/**
 * A request from Ask AI that waits for the reader: reads of their data, which
 * they allow or not, and changes to the open layout, which they apply or not.
 * Each kind takes its own yes: in a request with both, the reader answers the
 * reads first, so Apply never shares data that they did not allow.
 */
export function AskAiRequestCard({ request, onAnswer, inLayout = true }: AskAiRequestCardProps) {
  const t = useTranslation();
  const headingId = useId();
  const card = useRef<HTMLElement>(null);
  const activeLayoutId = useLayoutStore((s) => s.activeLayoutId);
  const record = useAskAiDecisions((s) => s.record);
  const reads = request.calls.filter((call) => call.kind !== 'change');
  // A change that the app answered at once goes back with the reads; the reader decides nothing.
  const changes = request.calls.filter(
    (call) => call.kind === 'change' && call.settled === undefined
  );
  const readable = reads.some((call) => !call.unavailable);
  const change = changeState(changes);
  const applicable =
    inLayout && changes.some((call) => !call.unavailable && layoutOf(call) === activeLayoutId);
  const busy = request.state !== 'asking';
  const appliedOnce = useAskAiPrefs((s) => s.appliedOnce);
  // Reads that the reader allowed for this chat or always go without a card;
  // the choice as the card first showed holds while it waits. The card mounts
  // while the calls load, so the answer comes from the choice alone.
  const [allowedBefore] = useState(() => readsAllowed(useAskAiPrefs.getState()));
  const [readsAnswer, setReadsAnswer] = useState<boolean | null>(allowedBefore ? true : null);
  const asking = request.state === 'asking';
  const silent = allowedBefore && readable && change !== 'ok';

  const answered = useRef(false);
  useEffect(() => {
    if (!silent || !asking || answered.current) return;
    answered.current = true;
    onAnswer({ reads: true });
  }, [silent, asking, onAnswer]);

  // The whole card comes into view when it asks, so Apply is never below the fold.
  useEffect(() => {
    const el = card.current;
    if (!asking || !el || typeof el.scrollIntoView !== 'function') return;
    el.scrollIntoView({ block: 'nearest', behavior: reduceMotion() ? 'auto' : 'smooth' });
  }, [asking]);

  function answerReads(allow: boolean, scope?: 'chat' | 'always'): void {
    const prefs = useAskAiPrefs.getState();
    if (scope === 'chat') prefs.allowReadsForChat();
    if (scope === 'always') prefs.allowReadsAlways();
    if (change === 'ok') setReadsAnswer(allow);
    else onAnswer({ reads: allow });
  }

  function answerChanges(apply: boolean): void {
    if (!apply) {
      for (const call of changes) {
        if (!call.unavailable) record(call.id, { outcome: 'declined', summary: call.title });
      }
    }
    onAnswer({ ...(readable ? { reads: readsAnswer === true } : {}), changes: apply });
  }

  if (silent) return null;
  if (request.state === 'loading') {
    return (
      <section className="rounded-xl border border-stroke-subtle bg-surface/50 p-3 text-sm text-content-secondary">
        {t('askAi.request.loading')}
      </section>
    );
  }

  const title = change === 'none' ? t('askAi.request.readTitle') : (changes[0]?.title ?? '');
  return (
    <section
      ref={card}
      className={cn(
        'animate-fade-in-up overflow-hidden rounded-xl border bg-surface/50',
        change === 'none' ? 'border-stroke' : 'border-stroke-strong shadow-[var(--shadow-floating)]'
      )}
      role="group"
      aria-labelledby={headingId}
    >
      <div className="flex items-center gap-2.5 px-3.5 py-3">
        <span className="inline-flex h-7 w-7 flex-none items-center justify-center rounded-[7px] bg-accent-muted text-accent">
          {change === 'none' ? (
            <Glyph paths={['M3 4.5h10M3 8h10M3 11.5h6']} className="h-3.5 w-3.5" />
          ) : (
            <Glyph paths={['M2.5 2.5h11v11h-11z', 'M2.5 9h11M7 9v4.5']} className="h-3.5 w-3.5" />
          )}
        </span>
        <div className="min-w-0">
          <p className="text-micro font-semibold tracking-wide text-content-tertiary uppercase">
            {change === 'none' ? t('askAi.request.eyebrow') : t('askAi.change.title')}
          </p>
          <h3 id={headingId} className="text-sm leading-5 font-semibold text-content">
            {title || t('askAi.change.title')}
          </h3>
        </div>
      </div>
      {changes.map((call) => (
        <ChangeSection key={call.id} call={call} />
      ))}
      {reads.length > 0 && !allowedBefore && (
        <div className={cn('space-y-2 px-3.5', change === 'none' ? 'pb-3' : 'py-3')}>
          <p className="text-xs text-content-secondary">{t('askAi.request.readHint')}</p>
          <ul className="space-y-1.5">
            {reads.map((call) => (
              <li key={call.id} className="text-sm">
                <span className="font-medium text-content">{call.title}</span>
                {call.unavailable ? (
                  <span className="block text-xs text-content-tertiary">
                    {t('askAi.request.unavailable')}
                  </span>
                ) : (
                  call.preview && (
                    <details className="mt-1 text-xs text-content-secondary">
                      <summary className="cursor-pointer">
                        {t('askAi.request.whatItShares')}
                      </summary>
                      <pre className="mt-1 max-h-48 overflow-auto rounded bg-surface p-2 font-mono text-micro whitespace-pre-wrap">
                        {call.preview}
                      </pre>
                    </details>
                  )
                )}
              </li>
            ))}
          </ul>
          {readable && (
            <p className="text-xs text-content-tertiary">
              {t('askAi.request.readNote')}{' '}
              <a
                className="text-accent underline underline-offset-2"
                href={PRIVACY_LINK}
                target="_blank"
                rel="noopener noreferrer"
              >
                {t('askAi.request.privacy')}
              </a>
            </p>
          )}
          {readable && readsAnswer === false && (
            <p className="text-xs text-content-secondary">{t('askAi.step.notShared')}</p>
          )}
        </div>
      )}
      <div className="px-3.5 pb-3.5">
        {change === 'ok' && !inLayout && (
          <p className="mb-2.5 text-xs text-content-secondary">
            {t('askAi.change.layoutOnly', { tool: t('toolSwitcher.layout') })}
          </p>
        )}
        {change === 'ok' && !appliedOnce && (readsAnswer !== null || !readable) && (
          <p className="mb-2.5 flex items-start gap-2 rounded-lg bg-surface-elevated px-2.5 py-2 text-xs leading-4 text-content-secondary">
            <Glyph
              paths={['M8 2a6 6 0 1 0 0 12A6 6 0 0 0 8 2z', 'M8 7.2v3.6M8 5h.01']}
              className="mt-px h-3.5 w-3.5 flex-none text-content-tertiary"
            />
            {t('askAi.change.firstTime')}
          </p>
        )}
        <div className="flex flex-wrap gap-2">
          {readable && readsAnswer === null ? (
            <>
              <Button
                variant="primary"
                className="flex-1 whitespace-nowrap"
                disabled={busy}
                onClick={() => answerReads(true, 'chat')}
              >
                {t('askAi.request.allowChat')}
              </Button>
              <Button
                variant="secondary"
                className="flex-1 whitespace-nowrap"
                disabled={busy}
                onClick={() => answerReads(true, 'always')}
              >
                {t('askAi.request.allowAlways')}
              </Button>
              <Button
                variant="ghost"
                className="basis-full"
                disabled={busy}
                onClick={() => answerReads(false)}
              >
                {t('askAi.request.notNow')}
              </Button>
            </>
          ) : change === 'ok' ? (
            <>
              <Button
                variant="primary"
                className="flex-1"
                disabled={busy || !applicable}
                onClick={() => answerChanges(true)}
              >
                {t('askAi.change.apply')}
              </Button>
              <Button
                variant="secondary"
                className="flex-1"
                disabled={busy}
                onClick={() => answerChanges(false)}
              >
                {t('askAi.change.dontApply')}
              </Button>
            </>
          ) : (
            <Button
              variant="secondary"
              className="flex-1"
              disabled={busy}
              onClick={() => onAnswer({})}
            >
              {t('askAi.request.continue')}
            </Button>
          )}
        </div>
        {change === 'ok' && appliedOnce && (readsAnswer !== null || !readable) && (
          <p className="mt-2 text-center text-micro text-content-tertiary">
            {t('askAi.change.undoNote')}
          </p>
        )}
      </div>
    </section>
  );
}
