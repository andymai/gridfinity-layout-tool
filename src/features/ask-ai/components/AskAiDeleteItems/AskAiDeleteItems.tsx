import type { PreparedCall } from '@/agent/client/session';
import { useCurrentLocale, useTranslation } from '@/i18n';
import { isFoundStamp } from '@/shared/utils/editStamp';
import { deleteData } from '../../utils/deleteCalls';

export function AskAiDeleteItems({ call }: { readonly call: PreparedCall }) {
  const t = useTranslation();
  const locale = useCurrentLocale();
  const deletes = deleteData(call)?.deletes ?? [];
  if (deletes.length === 0) return null;
  const date = new Intl.DateTimeFormat(locale, { dateStyle: 'medium' });
  return (
    <div className="space-y-2 border-t border-stroke-subtle px-3.5 py-3 text-sm">
      <ul className="max-h-60 space-y-1.5 overflow-auto">
        {deletes.map(({ kind, id, name, size, modified }) => (
          <li key={`${kind}:${id}`}>
            <span className="block font-medium break-words text-content">{name}</span>
            <span className="block text-xs text-content-tertiary">
              {[
                t(kind === 'layout' ? 'askAi.rename.layout' : 'askAi.rename.design'),
                ...(size === null ? [] : [size]),
                ...(Number.isFinite(modified) && !isFoundStamp(modified)
                  ? [t('askAi.delete.changed', { date: date.format(modified) })]
                  : []),
              ].join(' · ')}
            </span>
          </li>
        ))}
      </ul>
      <p className="text-xs text-content-secondary">{t('askAi.delete.note')}</p>
    </div>
  );
}
