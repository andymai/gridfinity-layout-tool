import { useMemo } from 'react';
import type { PreparedCall } from '@/agent/client/session';
import { useTranslation } from '@/i18n';
import { useLayoutStore } from '@/core/store';
import { currentBaseplateChange } from '../../utils/baseplateCalls';
import type { BaseplateCallData } from '../../utils/baseplateCalls';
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

/** The settings that a proposed baseplate change moves, grouped by kind, each with its old and new value. */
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
  const { now, groups } = useMemo(() => {
    void live;
    void drawer;
    const current = currentBaseplateChange(call);
    const sent = (call.data as BaseplateCallData | null)?.changes ?? [];
    const changes = current?.kind === 'preview' ? current.changes : sent;
    return { now: current, groups: baseplateRows(changes, t) };
  }, [call, live, drawer, t]);
  return (
    <div className="space-y-2.5 border-t border-stroke-subtle px-3.5 py-3">
      <AskAiSettingGroups groups={groups} />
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
