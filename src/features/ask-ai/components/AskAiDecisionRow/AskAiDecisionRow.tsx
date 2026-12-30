import { useLayoutStore } from '@/core/store';
import { Button, cn } from '@/design-system';
import type { Decided, RenameTally } from '@/agent/client/history';
import { useCurrentLocale, useTranslation } from '@/i18n';
import { useChangeUndo } from '../../hooks/useChangeUndo';
import { useDesignShown } from '../../hooks/useDesignShown';
import { useAskAiDecisions } from '../../store/askAiDecisions';
import type { AskAiMode } from '../../utils/askAiMode';
import { renameSummary } from '../../utils/renameSummary';
import type { Decision } from '../../store/askAiDecisions';
import { AskAiDrawerMap } from '../AskAiDrawerMap';
import { AskAiSettingGroups } from '../AskAiSettingChanges';
import type { ControlLinks } from '../AskAiSettingChanges';

export interface AskAiDecisionRowProps {
  /** The id of the change call that the reader decided on. */
  readonly callId: string;
  /** The tool on screen. A design change's Undo shows only in the bin designer. */
  readonly toolMode?: AskAiMode | null;
  /** What the stored chat tells about the call, for a tab that holds no decision of its own. */
  readonly stored?: {
    readonly decided: Decided;
    readonly summary: string;
    readonly rename?: RenameTally;
  };
  /** Points a listed setting at its control, while its tool is on screen. */
  readonly links?: ControlLinks;
}

const CHECK = 'M3.5 8.5l3 3 6-7';
const UNDO = ['M4 6h6a3 3 0 0 1 0 6H7', 'M6 3.5L3.5 6 6 8.5'];

/**
 * What a change card leaves after the reader decides: the applied set, with
 * Undo while it is the last undo step, or a set that did not apply.
 */
export function AskAiDecisionRow({
  callId,
  toolMode = 'layout',
  stored,
  links,
}: AskAiDecisionRowProps) {
  const t = useTranslation();
  const locale = useCurrentLocale();
  const own = useAskAiDecisions((s) => s.decisions[callId] as Decision | undefined);
  const storedExport = stored?.decided === 'opened' || stored?.decided === 'notOpened';
  const storedUnsure = stored?.decided === 'unconfirmed';
  const storedReport = storedUnsure || stored?.decided === 'sent' || stored?.decided === 'notSent';
  const decision: Decision | undefined =
    own ??
    (stored && {
      outcome:
        storedUnsure ||
        stored.decided === 'declined' ||
        stored.decided === 'notOpened' ||
        stored.decided === 'notSent'
          ? 'declined'
          : 'applied',
      ...(storedExport ? { tool: 'export' as const } : {}),
      ...(storedReport ? { tool: 'report' as const } : {}),
      ...(storedUnsure ? { unconfirmed: true as const } : {}),
      // A declined export sent no name to the chat, so its stored row has none.
      summary:
        stored.summary !== ''
          ? stored.summary
          : storedExport
            ? t('common.export')
            : t('askAi.change.title'),
      ...(stored.rename === undefined ? {} : renameSummary(stored.summary, stored.rename, t)),
      ...(stored.decided === 'created' ? { created: true } : {}),
    });
  const { undo } = useChangeUndo(callId, decision, toolMode);
  const kept = decision?.rows;
  const designOnScreen = useDesignShown(kept?.tool === 'designer' ? kept.design : null);
  const activeLayoutId = useLayoutStore((s) => s.activeLayoutId);
  const rowsOnScreen =
    kept?.tool === 'designer' ? designOnScreen : kept?.layoutId === activeLayoutId;
  const deleted = decision?.tool === 'delete';
  if (!decision) return null;
  const applied = decision.outcome === 'applied';
  const exported = decision.tool === 'export';
  const reported = decision.tool === 'report';
  const notDone = reported
    ? t(decision.unconfirmed ? 'askAi.report.unconfirmed' : 'askAi.report.notSent')
    : exported
      ? t('askAi.step.notOpened')
      : t('askAi.step.notApplied');
  const done = reported
    ? t('askAi.report.sent')
    : exported
      ? t('askAi.decision.opened')
      : t('askAi.decision.applied');
  const undone = applied && decision.undone === true;
  const inEffect = applied && !undone;
  const status = undone ? t('toast.undone') : applied ? done : notDone;
  const label = inEffect && decision.created === true ? t('askAi.decision.created') : status;
  const rows = applied && decision.rows?.groups.length ? decision.rows : undefined;
  const rowLinks = rows && rows.tool === toolMode && rowsOnScreen ? links : undefined;
  return (
    <section
      aria-label={status}
      className={cn(
        'flex animate-fade-in-up gap-3 rounded-xl border border-stroke-subtle bg-surface/50 py-2.5 pr-2.5 pl-3',
        rows ? 'items-start' : 'items-center'
      )}
    >
      {applied && decision.grid && decision.bins && (
        <AskAiDrawerMap
          grid={decision.grid}
          bins={decision.bins}
          label={t('askAi.change.mapLabel')}
          tone="mini"
          className="h-12 w-15 flex-none rounded-md bg-surface"
        />
      )}
      <div className="min-w-0 flex-1">
        <p
          className={cn(
            'flex items-center gap-1 text-micro font-semibold tracking-wide uppercase',
            inEffect ? 'text-success' : 'text-content-tertiary'
          )}
        >
          {inEffect && (
            <svg
              viewBox="0 0 16 16"
              className="h-3 w-3"
              fill="none"
              stroke="currentColor"
              strokeWidth={2}
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <path d={CHECK} />
            </svg>
          )}
          {label}
        </p>
        <p className="mt-0.5 truncate text-sm font-medium text-content">{decision.summary}</p>
        {decision.unsaved !== undefined && decision.unsaved.length > 0 && (
          <p className="mt-0.5 text-xs text-content-secondary [overflow-wrap:anywhere]">
            {t(deleted ? 'askAi.delete.notDeleted' : 'askAi.rename.notRenamed', {
              names: new Intl.ListFormat(locale, { type: 'conjunction' }).format(decision.unsaved),
            })}
          </p>
        )}
        {rows && (
          <div className="mt-2">
            <AskAiSettingGroups groups={rows.groups} links={rowLinks} />
          </div>
        )}
      </div>
      {applied && undo && (
        <Button
          size="sm"
          variant="secondary"
          className="h-8 flex-none px-3"
          leftIcon={
            <svg
              viewBox="0 0 16 16"
              className="h-3.5 w-3.5"
              fill="none"
              stroke="currentColor"
              strokeWidth={1.6}
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              {UNDO.map((d) => (
                <path key={d} d={d} />
              ))}
            </svg>
          }
          onClick={undo}
        >
          {t('common.undo')}
        </Button>
      )}
    </section>
  );
}
