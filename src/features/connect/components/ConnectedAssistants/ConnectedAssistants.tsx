import { useEffect, useState } from 'react';
import { isOk } from '@/core/result';
import { useToastStore } from '@/core/store';
import { Button } from '@/design-system';
import { useTranslation } from '@/i18n';
import { endGrant, readGrants } from '../../utils/grantsApi';
import type { AssistantGrant } from '../../utils/grantsApi';
import { SCOPE_KEYS } from '../../utils/scopeKeys';

export function ConnectedAssistants() {
  const t = useTranslation();
  const addToast = useToastStore((s) => s.addToast);
  const [grants, setGrants] = useState<readonly AssistantGrant[]>([]);
  const [ending, setEnding] = useState<string | null>(null);

  useEffect(() => {
    let open = true;
    void readGrants().then((result) => {
      if (open && isOk(result)) setGrants(result.value);
    });
    return () => {
      open = false;
    };
  }, []);

  const end = async (grant: AssistantGrant) => {
    setEnding(grant.id);
    const result = await endGrant(grant.id);
    setEnding(null);
    if (isOk(result)) setGrants((list) => list.filter((one) => one.id !== grant.id));
    else addToast({ message: t('connect.assistants.endError'), type: 'error' });
  };

  if (grants.length === 0) return null;
  return (
    <section>
      <h3 className="text-base font-semibold text-content mb-3">
        {t('connect.assistants.heading')}
      </h3>
      <p className="text-xs text-content-tertiary mb-3">{t('connect.assistants.description')}</p>
      <ul className="space-y-2">
        {grants.map((grant) => (
          <li
            key={grant.id}
            className="rounded-md border border-stroke-subtle p-4 flex items-start justify-between gap-3"
          >
            <div className="min-w-0 space-y-1">
              <div className="text-sm text-content font-medium break-words">{grant.clientName}</div>
              <div className="text-xs text-content-tertiary break-words">
                {t('connect.assistants.since', {
                  host: grant.clientHost,
                  date: new Date(grant.createdAt).toLocaleDateString(undefined, {
                    dateStyle: 'medium',
                  }),
                })}
              </div>
              <ul className="text-xs text-content-secondary list-disc pl-5">
                {grant.scopes.map((scope) => (
                  <li key={scope}>{scope in SCOPE_KEYS ? t(SCOPE_KEYS[scope]) : scope}</li>
                ))}
              </ul>
            </div>
            <Button
              variant="ghost"
              className="shrink-0 whitespace-nowrap"
              disabled={ending !== null}
              onClick={() => void end(grant)}
              aria-label={t('connect.assistants.endLabel', { name: grant.clientName })}
            >
              {t('connect.assistants.end')}
            </Button>
          </li>
        ))}
      </ul>
    </section>
  );
}
