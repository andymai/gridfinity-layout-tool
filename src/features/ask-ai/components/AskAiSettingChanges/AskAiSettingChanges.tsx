import { useId, useMemo } from 'react';
import type { PreparedCall } from '@/agent/client/session';
import { useTranslation } from '@/i18n';
import { useLayoutStore } from '@/core/store';
import { currentBaseplateChange } from '../../utils/baseplateCalls';
import type { BaseplateCallData } from '../../utils/baseplateCalls';
import { findingRows } from '../../utils/findingRows';
import { baseplateRows } from '../../utils/settingRows';
import type { SettingRowGroup } from '../../utils/settingRows';

/** Changed settings under the heading of their kind, each with its old and new value. */
export function AskAiSettingGroups({ groups }: { readonly groups: readonly SettingRowGroup[] }) {
  const t = useTranslation();
  if (groups.length === 0) return null;
  return (
    <ul className="space-y-2.5">
      {groups.map(({ group, label, rows }) => (
        <li key={group} className="text-xs">
          <div className="mb-1 font-medium text-content">{label}</div>
          <ul className="space-y-0.5 text-content-secondary">
            {rows.map((row) => (
              <li key={row.path} className="flex flex-wrap gap-x-1.5">
                <span>{row.label}</span>
                <span className="text-content-tertiary">{row.from}</span>
                <span aria-hidden="true">→</span>
                <span className="sr-only">{t('askAi.setting.becomes')}</span>
                <span className="font-medium text-content">{row.to}</span>
              </li>
            ))}
          </ul>
        </li>
      ))}
    </ul>
  );
}

function PlateFindings({ data }: { readonly data: BaseplateCallData | null }) {
  const t = useTranslation();
  const findings = useMemo(() => findingRows(data?.findings ?? [], t), [data, t]);
  const titleId = useId();
  if (data?.checksFailed === true) {
    return <p className="text-xs text-warning">{t('askAi.change.plateChecksFailed')}</p>;
  }
  if (data?.findings === undefined) return null;
  if (findings.length === 0) {
    return <p className="text-xs text-content-secondary">{t('askAi.change.plateChecksClean')}</p>;
  }
  return (
    <div className="text-xs">
      <div id={titleId} className="mb-1 font-medium text-content">
        {t('askAi.change.plateFindingsTitle')}
      </div>
      <ul aria-labelledby={titleId} className="space-y-0.5">
        {findings.map((row) => (
          <li key={row.key} className={row.problem ? 'text-error' : 'text-warning'}>
            {t(row.problem ? 'askAi.change.findingProblem' : 'askAi.change.findingWarning', {
              label: row.label,
            })}
            {row.added && <span className="font-medium"> · {t('askAi.change.findingAdded')}</span>}
          </li>
        ))}
      </ul>
    </div>
  );
}

/**
 * The settings that a proposed baseplate change moves, grouped by kind, each
 * with its old and new value, and what the checks find on the proposed plate.
 */
export function AskAiSettingChanges({
  call,
  previewing,
}: {
  readonly call: PreparedCall;
  readonly previewing: boolean;
}) {
  const t = useTranslation();
  // The settings can change while the card waits, so the rows follow them, as Apply does.
  const live = useLayoutStore((s) => s.layout.baseplateParams);
  const drawer = useLayoutStore((s) => s.layout.drawer);
  const lowProfileBase = useLayoutStore((s) => s.layout.lowProfileBase);
  const { now, groups, eachBin } = useMemo(() => {
    void live;
    void drawer;
    void lowProfileBase;
    const current = currentBaseplateChange(call);
    const sent = (call.data as BaseplateCallData | null)?.changes ?? [];
    const changes = current?.kind === 'preview' ? current.changes : sent;
    return {
      now: current,
      groups: baseplateRows(changes, t),
      eachBin: changes.some((change) => change.path === 'lowProfileBase' && change.to === true),
    };
  }, [call, live, drawer, lowProfileBase, t]);
  return (
    <div className="space-y-2.5 border-t border-stroke-subtle px-3.5 py-3">
      <AskAiSettingGroups groups={groups} />
      {eachBin && (
        <p className="text-xs text-content-secondary">{t('baseplate.lowProfileBaseDetail')}</p>
      )}
      <PlateFindings data={call.data as BaseplateCallData | null} />
      {now?.kind === 'refused' && now.data.outcome === 'refused' && (
        <p className="text-xs text-warning" role="status">
          {t('askAi.change.refusedPlate', { reason: now.data.reason })}
        </p>
      )}
      {call.unavailable && (
        <p className="text-xs text-content-secondary">{t('askAi.change.unavailable')}</p>
      )}
      {previewing && !call.unavailable && (
        <p className="text-xs text-content-tertiary">{t('askAi.change.previewing')}</p>
      )}
    </div>
  );
}
