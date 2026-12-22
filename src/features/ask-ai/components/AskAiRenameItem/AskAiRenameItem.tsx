import type { PreparedCall } from '@/agent/client/session';
import type { PlannedRename } from '@/agent/reader/renameItem';
import { useTranslation } from '@/i18n';
import type { TFunction } from '@/i18n';
import type { RenameCallData } from '../../utils/renameCalls';

const kindOf = (rename: PlannedRename, t: TFunction): string =>
  rename.kind === 'layout' ? t('askAi.rename.layout') : t('askAi.rename.design');

export function AskAiRenameItem({ call }: { readonly call: PreparedCall }) {
  const t = useTranslation();
  const renames = (call.data as RenameCallData | null)?.renames ?? [];
  if (renames.length === 0) return null;
  const [rename] = renames;
  if (renames.length > 1) {
    return (
      <div className="border-t border-stroke-subtle px-3.5 py-3">
        <table className="w-full table-fixed text-left text-sm">
          <thead className="text-content-tertiary">
            <tr>
              <th scope="col" className="w-1/4 pb-1 font-normal">
                {t('askAi.rename.kind')}
              </th>
              <th scope="col" className="pb-1 pl-3 font-normal">
                {t('askAi.rename.from')}
              </th>
              <th scope="col" className="pb-1 pl-3 font-normal">
                {t('askAi.rename.to')}
              </th>
            </tr>
          </thead>
          <tbody>
            {renames.map((one) => (
              <tr key={`${one.kind}:${one.id}`} className="align-top">
                <td className="py-0.5 text-content-tertiary">{kindOf(one, t)}</td>
                <td className="py-0.5 pl-3 break-words text-content-secondary">{one.from}</td>
                <td className="py-0.5 pl-3 font-medium break-words text-content">{one.to}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    );
  }
  return (
    <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 border-t border-stroke-subtle px-3.5 py-3 text-sm">
      <dt className="text-content-tertiary">{t('askAi.rename.kind')}</dt>
      <dd className="text-content">{kindOf(rename, t)}</dd>
      <dt className="text-content-tertiary">{t('askAi.rename.from')}</dt>
      <dd className="break-words text-content-secondary">{rename.from}</dd>
      <dt className="text-content-tertiary">{t('askAi.rename.to')}</dt>
      <dd className="font-medium break-words text-content">{rename.to}</dd>
    </dl>
  );
}
