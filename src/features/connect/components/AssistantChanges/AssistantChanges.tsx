import { useEffect, useRef, useState } from 'react';
import { isOk } from '@/core/result';
import { useToastStore } from '@/core/store';
import { Button } from '@/design-system';
import { useFormatting, useTranslation } from '@/i18n';
import { readVersions, restoreVersion } from '../../utils/versionsApi';
import type { KeptVersion, KeptVersions, RestoreRefusal } from '../../utils/versionsApi';

const SHOWN_AT_FIRST = 5;
// `formatDate` formats a date, and a date style with a time style makes it throw.
const MOMENT: Intl.DateTimeFormatOptions = {
  year: 'numeric',
  month: 'short',
  day: 'numeric',
  hour: 'numeric',
  minute: '2-digit',
};

const REFUSAL_KEYS: Record<RestoreRefusal, string> = {
  same: 'connect.changes.same',
  settings: 'connect.changes.settings',
  changed: 'connect.changes.changed',
  gone: 'connect.changes.gone',
  quota: 'connect.changes.quota',
  unsent: 'connect.changes.unsent',
  failed: 'connect.changes.restoreError',
};

function causeKey(version: KeptVersion): string {
  if (version.cause === 'change') return 'connect.changes.changedBy';
  if (version.cause === 'delete') return 'connect.changes.deletedBy';
  return version.byMaker ? 'connect.changes.restoredByYou' : 'connect.changes.restoredBy';
}

export function AssistantChanges() {
  const t = useTranslation();
  const { formatDate } = useFormatting();
  const addToast = useToastStore((s) => s.addToast);
  const [kept, setKept] = useState<KeptVersions | null>(null);
  const [restoring, setRestoring] = useState<string | null>(null);
  const [showAll, setShowAll] = useState(false);
  const mounted = useRef(true);

  useEffect(() => {
    mounted.current = true;
    void readVersions().then((result) => {
      if (mounted.current && isOk(result)) setKept(result.value);
    });
    return () => {
      mounted.current = false;
    };
  }, []);

  const restore = async (version: KeptVersion) => {
    setRestoring(version.id);
    const result = await restoreVersion(version);
    if (isOk(result)) {
      addToast({ message: t('connect.changes.restored', { name: version.name }), type: 'success' });
    } else {
      addToast({
        message: t(REFUSAL_KEYS[result.error], { name: version.name }),
        type: result.error === 'same' ? 'info' : 'error',
      });
    }
    // A restore keeps one more copy, and a refusal can mean that this list is old.
    const next = await readVersions();
    if (!mounted.current) return;
    if (isOk(next)) setKept(next.value);
    setRestoring(null);
  };

  if (kept === null || kept.versions.length === 0) return null;
  const shown = showAll ? kept.versions : kept.versions.slice(0, SHOWN_AT_FIRST);
  return (
    <section>
      <h3 className="text-base font-semibold text-content mb-3">{t('connect.changes.heading')}</h3>
      <p className="text-xs text-content-tertiary mb-3">
        {t('connect.changes.description', { days: kept.keptDays })}
      </p>
      <ul className="space-y-2">
        {shown.map((version) => {
          const date = formatDate(version.createdAt, MOMENT);
          return (
            <li
              key={version.id}
              className="rounded-md border border-stroke-subtle p-4 flex flex-col items-start gap-3 sm:flex-row sm:justify-between"
            >
              <div className="min-w-0 space-y-1">
                <div className="text-sm text-content font-medium break-words">
                  {t(
                    version.kind === 'layout'
                      ? 'connect.proposals.layout'
                      : 'connect.proposals.design',
                    { name: version.name }
                  )}
                </div>
                <div className="text-xs text-content-secondary break-words">
                  {t(causeKey(version), { name: version.by })}
                </div>
                {version.note !== undefined && (
                  <div className="text-xs text-content-secondary break-words">{version.note}</div>
                )}
                <div className="text-xs text-content-tertiary">
                  {t('connect.changes.keptOn', { date })}
                </div>
              </div>
              <Button
                variant="secondary"
                className="shrink-0 whitespace-nowrap"
                disabled={restoring !== null}
                onClick={() => void restore(version)}
                aria-label={t('connect.changes.restoreLabel', { name: version.name, date })}
              >
                {t('snapshots.restore')}
              </Button>
            </li>
          );
        })}
      </ul>
      {!showAll && kept.versions.length > SHOWN_AT_FIRST && (
        <Button variant="ghost" className="mt-2" onClick={() => setShowAll(true)}>
          {t('connect.changes.showAll', { count: kept.versions.length })}
        </Button>
      )}
    </section>
  );
}
