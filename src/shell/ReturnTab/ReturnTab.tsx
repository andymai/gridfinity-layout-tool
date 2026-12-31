import type { JSX } from 'react';
import { useTranslation } from '@/i18n';
import { appAddress } from '@/shared/supporter/returnTab';
import type { ReturnKind } from '@/shared/supporter/returnTab';

/** The end of a tab that the app opened for a payment or a sign-in. The maker's work is in another tab. */
export function ReturnTab({ kind }: { readonly kind: ReturnKind }): JSX.Element {
  const t = useTranslation();
  const waits = new URLSearchParams(window.location.search).get('waits');
  const line =
    kind === 'paid'
      ? `paidLine.${waits === 'trace' || waits === 'question' ? waits : 'none'}`
      : `${kind}Line`;
  return (
    <main className="flex min-h-screen flex-col items-center justify-center gap-3 bg-surface p-6 text-center text-content">
      <h1 className="text-xl font-semibold text-balance">{t(`supporter.return.${kind}`)}</h1>
      <p className="max-w-md text-base text-balance text-content-secondary">
        {t(`supporter.return.${line}`)}
      </p>
      <a
        className="mt-2 inline-flex min-h-[44px] items-center text-sm text-content-secondary underline underline-offset-2 hover:text-content"
        href={appAddress()}
      >
        {t('supporter.return.here')}
      </a>
    </main>
  );
}
