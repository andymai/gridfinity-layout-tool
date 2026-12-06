import { useEffect, useState } from 'react';
import { Alert, Button, Card, Checkbox, Spinner } from '@/design-system';
import { useTranslation } from '@/i18n';
import { isOk } from '@/core/result';
import { signInUrl } from '@/core/sync/session/sessionApi';
import type { AuthProvider } from '@/core/sync/session/sessionApi';
import { useSessionStore } from '@/core/sync/session/useSession';
import { saveAuthReturnPath } from '@/shared/utils/communityReturnPath';
import { answerConsentRequest, readConsentRequest } from '../../utils/consentApi';
import type { ConsentError, ConsentRequest } from '../../utils/consentApi';
import { SCOPE_KEYS } from '../../utils/scopeKeys';

type PageError =
  | Exclude<ConsentError, 'signedOut'>
  | 'invalidClient'
  | 'invalidRedirect'
  | 'rateLimited';

const QUERY_ERRORS: Readonly<Record<string, PageError>> = {
  invalid_client: 'invalidClient',
  invalid_redirect: 'invalidRedirect',
  rate_limited: 'rateLimited',
  unavailable: 'unavailable',
};

const REQUEST_ID = /^[A-Za-z0-9_-]{43}$/;

interface Query {
  readonly requestId: string | null;
  readonly error: PageError | null;
}

function readQuery(): Query {
  const params = new URLSearchParams(window.location.search);
  const error = params.get('error');
  if (error !== null) return { requestId: null, error: QUERY_ERRORS[error] ?? 'failed' };
  const requestId = params.get('request');
  if (requestId === null || !REQUEST_ID.test(requestId))
    return { requestId: null, error: 'expired' };
  return { requestId, error: null };
}

function leaveTo(url: string): void {
  window.location.href = url;
}

interface ConnectPageProps {
  /** Leaves the app for a sign-in provider or for the client. Tests replace it. */
  navigate?: (url: string) => void;
}

export function ConnectPage({ navigate = leaveTo }: ConnectPageProps) {
  const t = useTranslation();
  const status = useSessionStore((s) => s.status);
  const [query] = useState(readQuery);
  const [request, setRequest] = useState<ConsentRequest | null>(null);
  const [error, setError] = useState<PageError | null>(query.error);
  const [signedOut, setSignedOut] = useState(false);
  const [sending, setSending] = useState(false);
  const [answerFailed, setAnswerFailed] = useState(false);
  const [optIn, setOptIn] = useState<readonly string[]>([]);
  const { requestId } = query;

  useEffect(() => {
    if (requestId === null || status !== 'authenticated') return;
    let current = true;
    void readConsentRequest(requestId).then((result) => {
      if (!current) return;
      if (isOk(result)) setRequest(result.value);
      else if (result.error === 'signedOut') setSignedOut(true);
      else setError(result.error);
    });
    return () => {
      current = false;
    };
  }, [requestId, status]);

  const signIn = (provider: AuthProvider) => {
    if (requestId !== null) saveAuthReturnPath(`/connect?request=${requestId}`);
    navigate(signInUrl(provider));
  };

  const answer = async (approve: boolean) => {
    if (requestId === null || sending) return;
    setSending(true);
    setAnswerFailed(false);
    const result = await answerConsentRequest(requestId, approve, optIn);
    if (isOk(result)) {
      navigate(result.value);
      return;
    }
    setSending(false);
    if (result.error === 'signedOut') setSignedOut(true);
    else if (result.error === 'failed') setAnswerFailed(true);
    else setError(result.error);
  };

  const needsSignIn = error === null && (status === 'anonymous' || signedOut);
  const loading = error === null && !needsSignIn && request === null;
  const optional = request?.optional ?? [];
  const included = request?.scopes.filter((scope) => !optional.includes(scope)) ?? [];
  const nothingChosen = included.length === 0 && optIn.length === 0;
  const sendsChangesWhenOff =
    included.includes('library:write') && optional.includes('library:edit');

  return (
    <div className="flex h-dvh flex-col items-center overflow-y-auto bg-surface px-4 py-10 text-content">
      <main className="w-full max-w-md">
        <Card padding="lg" className="flex flex-col gap-4">
          {/* h2: App renders the h1 for every surface. */}
          <h2 className="text-lg font-semibold">{t('connect.title')}</h2>

          {error !== null && (
            <>
              <Alert intent="error">{t(`connect.error.${error}`)}</Alert>
              <Button variant="secondary" onClick={() => navigate('/')}>
                {t('connect.openApp')}
              </Button>
            </>
          )}

          {loading && <Spinner label={t('loading.connect')} />}

          {needsSignIn && (
            <>
              <p className="text-sm text-content-secondary">{t('connect.signIn')}</p>
              <div className="flex flex-col gap-2">
                <Button variant="primary" onClick={() => signIn('google')}>
                  {t('auth.signInWithGoogle')}
                </Button>
                <Button variant="secondary" onClick={() => signIn('github')}>
                  {t('auth.signInWithGithub')}
                </Button>
              </div>
            </>
          )}

          {error === null && !needsSignIn && request !== null && (
            <>
              <p className="text-sm">{t('connect.request', { name: request.clientName })}</p>
              <Alert intent="warning">{t('connect.host', { host: request.clientHost })}</Alert>
              {included.length > 0 && (
                <div>
                  <p className="text-sm font-medium">{t('connect.scopesHeading')}</p>
                  <ul className="mt-1 list-disc pl-5 text-sm text-content-secondary">
                    {included.map((scope) => (
                      <li key={scope}>{scope in SCOPE_KEYS ? t(SCOPE_KEYS[scope]) : scope}</li>
                    ))}
                  </ul>
                </div>
              )}
              {optional.length > 0 && (
                <div className="flex flex-col gap-2">
                  <p className="text-sm font-medium">{t('connect.optionalHeading')}</p>
                  {optional.map((scope) => (
                    <Checkbox
                      key={scope}
                      size="lg"
                      label={scope in SCOPE_KEYS ? t(SCOPE_KEYS[scope]) : scope}
                      checked={optIn.includes(scope)}
                      disabled={sending}
                      onChange={(checked) =>
                        setOptIn(checked ? [...optIn, scope] : optIn.filter((one) => one !== scope))
                      }
                    />
                  ))}
                  {sendsChangesWhenOff && (
                    <p className="text-xs text-content-tertiary">{t('connect.scope.editOff')}</p>
                  )}
                </div>
              )}
              <p className="text-xs text-content-tertiary">
                {t('connect.redirect', { target: request.redirectTarget })}
              </p>
              {answerFailed && <Alert intent="error">{t('connect.error.failed')}</Alert>}
              <div className="flex justify-end gap-2">
                <Button variant="secondary" disabled={sending} onClick={() => void answer(false)}>
                  {t('connect.deny')}
                </Button>
                <Button
                  variant="primary"
                  disabled={sending || nothingChosen}
                  onClick={() => void answer(true)}
                >
                  {t('connect.allow')}
                </Button>
              </div>
            </>
          )}
        </Card>
      </main>
    </div>
  );
}
