import { useMemo } from 'react';
import type { PreparedCall } from '@/agent/client/session';
import { useTranslation } from '@/i18n';
import type { BaseplateCallData } from '../../utils/baseplateCalls';
import { baseplateRows } from '../../utils/settingRows';

/** The settings that a proposed baseplate change moves, grouped by kind, each with its old and new value. */
export function AskAiSettingChanges({
  call,
  previewing,
}: {
  readonly call: PreparedCall;
  readonly previewing: boolean;
}) {
  const t = useTranslation();
  const data = call.data as BaseplateCallData | null;
  const groups = useMemo(() => baseplateRows(data?.changes ?? [], t), [data, t]);
  return (
    <div className="space-y-2.5 border-t border-stroke-subtle px-3.5 py-3">
      {groups.length > 0 && (
        <ul className="space-y-2.5">
          {groups.map(({ group, rows }) => (
            <li key={group} className="text-xs">
              <div className="mb-1 font-medium text-content">
                {t(`askAi.setting.group.${group}`)}
              </div>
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
