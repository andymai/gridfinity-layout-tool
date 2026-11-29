import { useId, useMemo, useState } from 'react';
import { useShallow } from 'zustand/react/shallow';
import type { PreparedCall, ReaderRequest, RequestAnswer } from '@/agent/client/session';
import { useLayoutStore } from '@/core/store';
import { Button } from '@/design-system';
import { useLocale, useTranslation } from '@/i18n';
import { previewChanges } from '../../utils/changePreview';
import type { ChangeCallData } from '../../utils/browserCalls';
import { AskAiDrawerMap } from '../AskAiDrawerMap';

export interface AskAiRequestCardProps {
  readonly request: ReaderRequest;
  readonly onAnswer: (answer: RequestAnswer) => void;
}

const PRIVACY_LINK = '/docs/introduction/your-data#ask-ai';

const layoutOf = (call: PreparedCall): string | null =>
  (call.data as ChangeCallData | null)?.layoutId ?? null;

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
  return (
    <div className="space-y-2">
      {call.title && <p className="text-sm font-medium text-content">{call.title}</p>}
      {preview.lines.length > 0 && (
        <ul className="list-disc space-y-0.5 pl-5 text-xs text-content-secondary">
          {preview.lines.map((line, i) => (
            <li key={i}>{line}</li>
          ))}
        </ul>
      )}
      {preview.kind === 'preview' && (
        <>
          <AskAiDrawerMap
            grid={preview.grid}
            bins={preview.bins}
            label={t('askAi.change.mapLabel')}
          />
          <p className="text-xs text-content-tertiary">
            {preview.stashed > 0
              ? t('askAi.change.undoWithStash', { count: preview.stashed })
              : t('askAi.change.undo')}
          </p>
        </>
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
  );
}

function changeState(changes: readonly PreparedCall[]): 'none' | 'ok' | 'blocked' {
  if (changes.length === 0) return 'none';
  return changes.every((call) => call.unavailable) ? 'blocked' : 'ok';
}

/**
 * A request from Ask AI that waits for the reader: reads of their data, which
 * they allow or not, and changes to the open layout, which they apply or not.
 * Each kind takes its own yes: in a request with both, the reader answers the
 * reads first, so Apply never shares data that they did not allow.
 */
export function AskAiRequestCard({ request, onAnswer }: AskAiRequestCardProps) {
  const t = useTranslation();
  const headingId = useId();
  const activeLayoutId = useLayoutStore((s) => s.activeLayoutId);
  const reads = request.calls.filter((call) => call.kind !== 'change');
  // A change that the app answered at once goes back with the reads; the reader decides nothing.
  const changes = request.calls.filter(
    (call) => call.kind === 'change' && call.settled === undefined
  );
  const readable = reads.some((call) => !call.unavailable);
  const change = changeState(changes);
  const applicable = changes.some((call) => !call.unavailable && layoutOf(call) === activeLayoutId);
  const busy = request.state !== 'asking';
  const [readsAnswer, setReadsAnswer] = useState<boolean | null>(null);

  function answerReads(allow: boolean): void {
    if (change === 'ok') setReadsAnswer(allow);
    else onAnswer({ reads: allow });
  }

  function answerChanges(apply: boolean): void {
    onAnswer({ ...(readable ? { reads: readsAnswer === true } : {}), changes: apply });
  }

  if (request.state === 'loading') {
    return (
      <section className="rounded-lg border border-stroke-subtle bg-surface-secondary p-3 text-sm text-content-secondary">
        {t('askAi.request.loading')}
      </section>
    );
  }

  return (
    <section
      className="space-y-3 rounded-lg border border-stroke bg-surface-secondary p-3"
      role="group"
      aria-labelledby={headingId}
    >
      <h3 id={headingId} className="text-sm font-semibold text-content">
        {change === 'none' ? t('askAi.request.readTitle') : t('askAi.change.title')}
      </h3>
      {changes.map((call) => (
        <ChangeSection key={call.id} call={call} />
      ))}
      {reads.length > 0 && (
        <div className="space-y-2">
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
                      <pre className="mt-1 max-h-48 overflow-auto whitespace-pre-wrap rounded bg-surface p-2 font-mono text-micro">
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
        </div>
      )}
      {readable && readsAnswer === false && (
        <p className="text-xs text-content-secondary">{t('askAi.step.notShared')}</p>
      )}
      <div className="flex flex-wrap gap-2">
        {readable && readsAnswer === null ? (
          <>
            <Button size="sm" variant="primary" disabled={busy} onClick={() => answerReads(true)}>
              {t('askAi.request.allow')}
            </Button>
            <Button
              size="sm"
              variant="secondary"
              disabled={busy}
              onClick={() => answerReads(false)}
            >
              {t('askAi.request.deny')}
            </Button>
          </>
        ) : change === 'ok' ? (
          <>
            <Button
              size="sm"
              variant="primary"
              disabled={busy || !applicable}
              onClick={() => answerChanges(true)}
            >
              {t('askAi.change.apply')}
            </Button>
            <Button
              size="sm"
              variant="secondary"
              disabled={busy}
              onClick={() => answerChanges(false)}
            >
              {t('askAi.change.dontApply')}
            </Button>
          </>
        ) : (
          <Button size="sm" variant="secondary" disabled={busy} onClick={() => onAnswer({})}>
            {t('askAi.request.continue')}
          </Button>
        )}
      </div>
    </section>
  );
}
