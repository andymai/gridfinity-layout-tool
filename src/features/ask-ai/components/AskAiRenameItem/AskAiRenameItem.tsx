import type { PreparedCall } from '@/agent/client/session';
import { useTranslation } from '@/i18n';
import type { RenameCallData } from '../../utils/renameCalls';

export function AskAiRenameItem({ call }: { readonly call: PreparedCall }) {
  const t = useTranslation();
  const rename = (call.data as RenameCallData | null)?.rename ?? null;
  if (rename === null) return null;
  return (
    <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 border-t border-stroke-subtle px-3.5 py-3 text-sm">
      <dt className="text-content-tertiary">{t('askAi.rename.kind')}</dt>
      <dd className="text-content">
        {rename.kind === 'layout' ? t('askAi.rename.layout') : t('askAi.rename.design')}
      </dd>
      <dt className="text-content-tertiary">{t('askAi.rename.from')}</dt>
      <dd className="break-words text-content-secondary">{rename.from}</dd>
      <dt className="text-content-tertiary">{t('askAi.rename.to')}</dt>
      <dd className="font-medium break-words text-content">{rename.to}</dd>
    </dl>
  );
}
