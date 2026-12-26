import { useEffect, useId, useRef, useState } from 'react';
import { isDecided } from '@/agent/client/exchange';
import type { PreparedCall, ReaderRequest, RequestAnswer } from '@/agent/client/session';
import { useLayoutStore } from '@/core/store';
import { Button, cn } from '@/design-system';
import { useTranslation } from '@/i18n';
import { KEEP_IN_VIEW } from '../../hooks/useChatScroll';
import { useAskAiDecisions } from '../../store/askAiDecisions';
import { readsAllowed, useAskAiPrefs } from '../../store/askAiPrefs';
import type { ChangeCallData } from '../../utils/browserCalls';
import { changeShown } from '../../utils/changeOutcomes';
import { isBaseplateCall } from '../../utils/baseplateCalls';
import { isAppearanceCall } from '../../utils/appearanceCalls';
import { isDesignCall } from '../../utils/designCalls';
import type { DesignCallData } from '../../utils/designCalls';
import { exportElsewhereNote, exportToolOf, isExportCall } from '../../utils/exportCalls';
import { isCopySettingsCall } from '../../utils/copySettingsCalls';
import { isRenameCall } from '../../utils/renameCalls';
import { isDeleteCall } from '../../utils/deleteCalls';
import { isBinDesignsCall } from '../../utils/binDesignCalls';
import { isReportCall, reportData } from '../../utils/reportCalls';
import { isManageCall, manageUndoes } from '../../utils/manageCalls';
import type { AskAiMode } from '../../utils/askAiMode';
import { AskAiGlyph as Glyph } from '../AskAiGlyph';
import { AskAiDesignChanges } from '../AskAiDesignChanges';
import { AskAiLayoutChanges } from '../AskAiLayoutChanges';
import { AskAiNote } from '../AskAiNote';
import { AskAiSettingChanges } from '../AskAiSettingChanges';
import { AskAiAppearanceChanges } from '../AskAiAppearanceChanges';
import { AskAiDeleteItems } from '../AskAiDeleteItems';
import { AskAiRenameItem } from '../AskAiRenameItem';
import { AskAiBinDesigns } from '../AskAiBinDesigns';
import { AskAiReport } from '../AskAiReport';
import { AskAiManageItem } from '../AskAiManageItem';
import { AskAiExportCard } from '../AskAiExportCard';
import { AskAiCopySettingsCard } from '../AskAiCopySettingsCard';
import type { ControlLinks } from '../AskAiSettingChanges';

export interface AskAiRequestCardProps {
  readonly request: ReaderRequest;
  readonly onAnswer: (answer: RequestAnswer) => void;
  /**
   * The tool on screen. A change applies only in its own tool: a layout change
   * in the layout editor, where a shared room's provider writes the edits that
   * the room keeps, and a baseplate change on the baseplate page, which shows it.
   */
  readonly toolMode?: AskAiMode | null;
  readonly loadingText?: string;
  /** Points a row at its control, while the tool of the change is on screen. */
  readonly links?: ControlLinks;
}

const toolOf = (call: PreparedCall): AskAiMode =>
  isCopySettingsCall(call)
    ? 'designer'
    : isExportCall(call)
      ? exportToolOf(call)
      : isDesignCall(call)
        ? 'designer'
        : isBaseplateCall(call)
          ? 'baseplate'
          : 'layout';

const PRIVACY_LINK = '/docs/introduction/your-data#ask-ai';

const layoutOf = (call: PreparedCall): string | null =>
  (call.data as ChangeCallData | null)?.layoutId ?? null;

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
export function AskAiRequestCard({
  request,
  onAnswer,
  toolMode = 'layout',
  loadingText,
  links,
}: AskAiRequestCardProps) {
  const t = useTranslation();
  const headingId = useId();
  const activeLayoutId = useLayoutStore((s) => s.activeLayoutId);
  const record = useAskAiDecisions((s) => s.record);
  // A read that the app answered at once, such as the trace of a sent photo, is not the reader's to allow.
  const reads = request.calls.filter((call) => call.kind !== 'change' && !isDecided(call));
  // A change that the app answered at once goes back with the reads; the reader decides nothing.
  const changes = request.calls.filter((call) => call.kind === 'change' && !isDecided(call));
  const readable = reads.some((call) => !call.unavailable);
  const change = changeState(changes);
  const changeTool = changes[0] ? toolOf(changes[0]) : null;
  // Settings and saved items belong to no tool, so they apply from any of them.
  const anyTool =
    changes.length > 0 &&
    (isAppearanceCall(changes[0]) ||
      isRenameCall(changes[0]) ||
      isManageCall(changes[0]) ||
      isBinDesignsCall(changes[0]) ||
      isReportCall(changes[0]) ||
      isDeleteCall(changes[0]));
  const inTool = anyTool || changeTool === toolMode;
  // An export or copy card opens a window: it changes nothing, so it names no Apply and no Undo.
  const copying = changes.length > 0 && isCopySettingsCall(changes[0]);
  const exporting = copying || (changes.length > 0 && isExportCall(changes[0]));
  const reporting = changes.length > 0 && isReportCall(changes[0]);
  // The missing designs stay after an Undo, and their card says so.
  const undoes =
    !exporting &&
    !reporting &&
    !changes.some((call) => isBinDesignsCall(call) || (isManageCall(call) && !manageUndoes(call)));
  // A design change checks its design again at Apply, which refuses it for another design.
  const applicable =
    inTool &&
    changes.some(
      (call) =>
        !call.unavailable &&
        (isDesignCall(call) ||
          isExportCall(call) ||
          isCopySettingsCall(call) ||
          isAppearanceCall(call) ||
          isRenameCall(call) ||
          isManageCall(call) ||
          isReportCall(call) ||
          isDeleteCall(call) ||
          layoutOf(call) === activeLayoutId)
    );
  const busy = request.state !== 'asking';
  // A new design can also go into the open design, as the card's second Apply.
  const intoOpen = changes.some(
    (call) =>
      !call.unavailable &&
      isDesignCall(call) &&
      (call.data as DesignCallData | null)?.into !== undefined
  );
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

  useEffect(() => {
    if (silent || !asking) return;
    for (const call of request.calls) {
      if (call.kind === 'change' && !isDecided(call)) changeShown(call.id);
    }
  }, [silent, asking, request.calls]);

  function answerReads(allow: boolean, scope?: 'chat' | 'always'): void {
    const prefs = useAskAiPrefs.getState();
    if (scope === 'chat') prefs.allowReadsForChat();
    if (scope === 'always') prefs.allowReadsAlways();
    if (change === 'ok') setReadsAnswer(allow);
    else onAnswer({ reads: allow });
  }

  function answerChanges(apply: boolean | 'alternative'): void {
    if (!apply) {
      for (const call of changes) {
        if (call.unavailable) continue;
        record(call.id, {
          outcome: 'declined',
          summary: reportData(call)?.text ?? call.title,
          ...(isExportCall(call) || isCopySettingsCall(call) ? { tool: 'export' as const } : {}),
          ...(isReportCall(call) ? { tool: 'report' as const } : {}),
        });
      }
    }
    onAnswer({ ...(readable ? { reads: readsAnswer === true } : {}), changes: apply });
  }

  if (silent) return null;
  if (request.state === 'loading') {
    return (
      <section className="rounded-xl border border-stroke-subtle bg-surface/50 p-3 text-sm text-content-secondary">
        {loadingText ?? t('askAi.request.loading')}
      </section>
    );
  }
  if (reads.length === 0 && changes.length === 0) return null;

  const title = change === 'none' ? t('askAi.request.readTitle') : (changes[0]?.title ?? '');
  return (
    <section
      {...(asking ? { [KEEP_IN_VIEW]: '' } : {})}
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
            {change === 'none'
              ? t('askAi.request.eyebrow')
              : copying
                ? t('binDesigner.settingsSync.action')
                : exporting
                  ? t('common.export')
                  : reporting
                    ? t('askAi.report.eyebrow')
                    : t('askAi.change.title')}
          </p>
          <h3 id={headingId} className="text-sm leading-5 font-semibold text-content">
            {title || t('askAi.change.title')}
          </h3>
        </div>
      </div>
      {changes.map((call) =>
        isAppearanceCall(call) ? (
          <AskAiAppearanceChanges
            key={call.id}
            call={call}
            previewing={asking}
            toolMode={toolMode}
          />
        ) : isRenameCall(call) ? (
          <AskAiRenameItem key={call.id} call={call} />
        ) : isDeleteCall(call) ? (
          <AskAiDeleteItems key={call.id} call={call} />
        ) : isManageCall(call) ? (
          <AskAiManageItem key={call.id} call={call} />
        ) : isBinDesignsCall(call) ? (
          <AskAiBinDesigns key={call.id} call={call} />
        ) : isReportCall(call) ? (
          <AskAiReport key={call.id} call={call} />
        ) : isCopySettingsCall(call) ? (
          <AskAiCopySettingsCard key={call.id} call={call} />
        ) : isExportCall(call) ? (
          <AskAiExportCard key={call.id} call={call} />
        ) : isDesignCall(call) ? (
          <AskAiDesignChanges
            key={call.id}
            call={call}
            previewing={inTool && asking}
            links={toolOf(call) === toolMode ? links : undefined}
          />
        ) : isBaseplateCall(call) ? (
          <AskAiSettingChanges
            key={call.id}
            call={call}
            previewing={inTool && asking}
            links={
              toolOf(call) === toolMode && layoutOf(call) === activeLayoutId ? links : undefined
            }
          />
        ) : (
          <AskAiLayoutChanges key={call.id} call={call} previewing={inTool && asking} />
        )
      )}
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
                      {call.picture !== undefined && (
                        <img
                          className="mt-1 max-h-48 w-full rounded bg-surface object-contain"
                          src={`data:image/jpeg;base64,${call.picture}`}
                          alt={call.title}
                        />
                      )}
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
        {change === 'ok' && !inTool && (
          <p className="mb-2.5 text-xs text-content-secondary">
            {copying
              ? t('askAi.copySettings.designerOnly', { tool: t('toolSwitcher.binDesigner') })
              : exporting
                ? exportElsewhereNote(changeTool, t)
                : changeTool === 'baseplate'
                  ? t('askAi.change.baseplateOnly', { tool: t('toolSwitcher.baseplateGenerator') })
                  : changeTool === 'designer'
                    ? t('askAi.change.designerOnly', { tool: t('toolSwitcher.binDesigner') })
                    : t('askAi.change.layoutOnly', { tool: t('toolSwitcher.layout') })}
          </p>
        )}
        {change === 'ok' && undoes && !appliedOnce && (readsAnswer !== null || !readable) && (
          <AskAiNote className="mb-2.5">
            {t(intoOpen ? 'askAi.change.firstTimeChoose' : 'askAi.change.firstTime')}
          </AskAiNote>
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
          ) : change === 'ok' && intoOpen ? (
            <>
              <Button
                variant="primary"
                className="flex-1 whitespace-nowrap"
                disabled={busy || !applicable}
                onClick={() => answerChanges(true)}
              >
                {t('askAi.change.makeNew')}
              </Button>
              <Button
                variant="secondary"
                className="flex-1 whitespace-nowrap"
                disabled={busy || !applicable}
                onClick={() => answerChanges('alternative')}
              >
                {t('askAi.change.changeOpen')}
              </Button>
              <Button
                variant="ghost"
                className="basis-full"
                disabled={busy}
                onClick={() => answerChanges(false)}
              >
                {t('askAi.change.dontApply')}
              </Button>
            </>
          ) : change === 'ok' ? (
            <>
              <Button
                variant="primary"
                className={cn('flex-1', exporting && 'whitespace-nowrap')}
                disabled={busy || !applicable}
                onClick={() => answerChanges(true)}
              >
                {copying
                  ? t('askAi.copySettings.open')
                  : exporting
                    ? t('askAi.export.open')
                    : reporting
                      ? t('askAi.report.send')
                      : t('askAi.change.apply')}
              </Button>
              <Button
                variant="secondary"
                className="flex-1"
                disabled={busy}
                onClick={() => answerChanges(false)}
              >
                {exporting
                  ? t('askAi.request.notNow')
                  : reporting
                    ? t('askAi.report.dontSend')
                    : t('askAi.change.dontApply')}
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
        {change === 'ok' && undoes && appliedOnce && (readsAnswer !== null || !readable) && (
          <p className="mt-2 text-center text-micro text-content-tertiary">
            {t('askAi.change.undoNote')}
          </p>
        )}
      </div>
    </section>
  );
}
