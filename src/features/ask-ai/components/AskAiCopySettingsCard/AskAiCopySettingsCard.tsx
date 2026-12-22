import type { PreparedCall } from '@/agent/client/session';
import { useTranslation } from '@/i18n';
import { copySettingsDataOf } from '../../utils/copySettingsCalls';

export interface AskAiCopySettingsCardProps {
  readonly call: PreparedCall;
}

export function AskAiCopySettingsCard({ call }: AskAiCopySettingsCardProps) {
  const t = useTranslation();
  const data = copySettingsDataOf(call);
  const copy = data?.copy ?? null;
  if (data === null || copy === null) {
    return (
      <p className="border-t border-stroke-subtle px-3.5 py-3 text-sm text-content-secondary">
        {t('askAi.copySettings.unavailable')}
      </p>
    );
  }
  return (
    <div className="border-t border-stroke-subtle px-3.5 py-3">
      <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-sm">
        <dt className="text-content-tertiary">{t('binDesigner.settingsSync.from')}</dt>
        <dd className="min-w-0 truncate font-medium text-content">{copy.name}</dd>
        <dt className="text-content-tertiary">{t('binDesigner.settingsSync.to')}</dt>
        <dd className="text-content">{copy.designs}</dd>
        <dt className="text-content-tertiary">{t('askAi.copySettings.settings')}</dt>
        <dd className="text-content">{data.labels.map((key) => t(key)).join(', ')}</dd>
      </dl>
      {copy.skips > 0 && (
        <p className="mt-2 text-xs text-content-secondary">
          {t('askAi.copySettings.skips', { count: copy.skips })}
        </p>
      )}
      <p className="mt-2 text-xs text-content-tertiary">{t('askAi.copySettings.note')}</p>
    </div>
  );
}
