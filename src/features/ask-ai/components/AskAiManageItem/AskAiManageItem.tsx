import type { PreparedCall } from '@/agent/client/session';
import { useTranslation } from '@/i18n';
import type { TFunction } from '@/i18n';
import { manageData } from '../../utils/manageCalls';
import type { ManageCallData } from '../../utils/manageCalls';

const KINDS = {
  layout: 'askAi.rename.layout',
  design: 'askAi.rename.design',
  baseplate: 'toolSwitcher.baseplateGenerator',
} as const;

function noteOf({ plan, shared }: ManageCallData, t: TFunction): string | null {
  if (plan === null) return null;
  if (plan.closes === true) return t('askAi.items.closesNote');
  if (plan.action === 'new') return t('askAi.items.newNote');
  if (plan.action === 'duplicate') return t('askAi.items.copyNote');
  if (plan.kind !== 'baseplate') return t('askAi.items.openNote');
  return shared ? t('askAi.items.sharedNote') : null;
}

export function AskAiManageItem({ call }: { readonly call: PreparedCall }) {
  const t = useTranslation();
  const data = manageData(call);
  if (data === null || data.plan === null) return null;
  const { plan, newName } = data;
  const rows: readonly (readonly [string, string])[] = [
    [t('askAi.rename.kind'), t(KINDS[plan.kind])],
    ...(plan.action === 'duplicate' && newName !== null
      ? [[t('askAi.items.copyName'), newName] as const]
      : []),
    ...(plan.layout === undefined ? [] : [[t('askAi.items.forLayout'), plan.layout.name] as const]),
  ];
  const note = noteOf(data, t);
  return (
    <div className="space-y-2 border-t border-stroke-subtle px-3.5 py-3 text-sm">
      <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1">
        {rows.map(([label, value]) => (
          <div key={label} className="contents">
            <dt className="text-content-tertiary">{label}</dt>
            <dd className="min-w-0 break-words text-content">{value}</dd>
          </div>
        ))}
      </dl>
      {data.stashed > 0 && (
        <p className="text-xs text-content-secondary">
          {t('askAi.change.group.stashed', { count: data.stashed })}
        </p>
      )}
      {note !== null && <p className="text-xs text-content-secondary">{note}</p>}
    </div>
  );
}
