import { Fragment, useEffect, useRef, useState } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { Alert, Button, Switch } from '@/design-system';
import { useTranslation } from '@/i18n';
import { useSettingsStore } from '@/core/store';
import { setEmailConsentUserId, useEmailConsentUserId } from '@/shared/analytics/posthog';
import { useSessionStore } from '@/core/sync/session/useSession';
import { signInUrl, type SessionUser } from '@/core/sync/session/sessionApi';
import { useSyncStatusStore, type DeviceFailure } from '@/core/sync/status';
import type { SyncKind } from '@/core/sync/adapters/types';
import { useSignOutFlow } from '@/shared/sync/useSignOutFlow';
import { useDeleteAccountFlow } from '@/shell/sync/useDeleteAccountFlow';
import { useToastStore } from '@/core/store';
import { useLibraryStore } from '@/core/store/library';
import { AssistantChanges, AssistantProposals, ConnectedAssistants } from '@/features/connect';

const PROVIDER_LABEL_KEY = {
  google: 'auth.providerGoogle',
  github: 'auth.providerGithub',
} as const;

const KIND_LABEL_KEY = {
  layouts: 'layouts.layouts',
  designs: 'layouts.binDesigns',
  baseplates: 'baseplate.library.baseplates',
  designVersions: 'binDesigner.versions.title',
  folders: 'layouts.folders.tree',
  cutoutItems: 'binDesigner.variants.cutouts',
  cutoutFolders: 'binDesigner.variants.cutouts',
  settings: 'settings.title',
} as const satisfies Record<SyncKind, string>;

export function AccountTab() {
  const t = useTranslation();

  const { status, user } = useSessionStore(useShallow((s) => ({ status: s.status, user: s.user })));
  const sync = useSyncStatusStore(
    useShallow((s) => ({
      state: s.state,
      lastSyncedAt: s.lastSyncedAt,
      pendingCount: s.pendingCount,
      lastError: s.lastError,
    }))
  );
  const layoutCount = useLibraryStore((s) => s.library.entries.length);
  const analyticsEnabled = useSettingsStore((s) => s.settings.analyticsEnabled);
  const emailConsentUserId = useEmailConsentUserId();

  const { signOut, dialog: signOutDialog } = useSignOutFlow();
  const { deleteAccount, dialog: deleteAccountDialog } = useDeleteAccountFlow();
  const addToast = useToastStore((s) => s.addToast);

  const [lastDeletion, setLastDeletion] = useState<{
    status: 'deleted' | 'error';
    userBefore: SessionUser | null;
  } | null>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const unfinishedRef = useRef<HTMLDivElement>(null);

  const handleDeleteAccount = async () => {
    const deletedUserId = user?.userId;
    const result = await deleteAccount();
    if (result.status === 'cancelled') return;
    setLastDeletion({
      status: result.status,
      userBefore: result.status === 'error' ? result.userBefore : null,
    });
    if (result.status === 'deleted') {
      if (deletedUserId === emailConsentUserId) setEmailConsentUserId('');
    } else if (useSessionStore.getState().status === 'authenticated') {
      addToast({ message: t('account.deleteAccount.errorToast'), type: 'error' });
    } else if (rootRef.current === null) {
      // Turning a phone closes the settings, and with them the notice below.
      addToast({ message: t('account.deleteAccount.unfinished'), type: 'error', duration: 0 });
    }
  };

  // A deletion ends the session first, and each answer of the server makes a new
  // user object. So a new one here means that the deletion did not start, and a
  // sign-out from now on has nothing to do with it.
  if (lastDeletion && user && user !== lastDeletion.userBefore) setLastDeletion(null);

  // The button that had the focus goes away with the session.
  const signedOutByDeletion = lastDeletion !== null && status === 'anonymous';
  useEffect(() => {
    if (signedOutByDeletion) (unfinishedRef.current ?? headingRef.current)?.focus();
  }, [signedOutByDeletion]);

  return (
    <div id="account" ref={rootRef} className="space-y-8">
      <section>
        <h3
          ref={headingRef}
          tabIndex={-1}
          className="text-base font-semibold text-content mb-3 outline-none!"
        >
          {t('account.identity.heading')}
        </h3>
        {signedOutByDeletion && lastDeletion.status === 'error' && (
          <Alert ref={unfinishedRef} tabIndex={-1} intent="error" size="md" className="mb-3">
            {t('account.deleteAccount.unfinished')}
          </Alert>
        )}
        {status === 'authenticated' && user ? (
          <div className="rounded-md border border-stroke-subtle p-4 space-y-1">
            <div className="text-sm text-content font-medium">{user.displayName ?? user.email}</div>
            <div className="text-xs text-content-tertiary">{user.email}</div>
            <div className="text-xs text-content-tertiary">
              {t('account.identity.signedInVia', {
                provider: t(PROVIDER_LABEL_KEY[user.provider]),
              })}
            </div>
          </div>
        ) : status === 'anonymous' ? (
          <div className="rounded-md border border-stroke-subtle p-4 space-y-4">
            <div className="space-y-1">
              <div className="text-sm text-content font-medium">
                {t('account.localMode.heading')}
              </div>
              <div className="text-xs text-content-tertiary">
                {t('account.localMode.description')}
              </div>
              <div className="text-xs text-content-tertiary">
                {layoutCount > 0
                  ? t('account.localMode.savedOnDeviceCount', { count: layoutCount })
                  : t('account.localMode.readyWhenYouAre')}
              </div>
            </div>

            <div className="space-y-2">
              <div className="text-xs text-content-secondary">
                {t('account.localMode.benefitsIntro')}
              </div>
              <ul className="text-xs text-content-secondary list-disc pl-5 space-y-1">
                <li>{t('account.localMode.benefitDevices')}</li>
                <li>{t('account.localMode.benefitNoLoss')}</li>
              </ul>
            </div>

            <div className="flex flex-wrap items-center gap-3">
              <Button variant="primary" onClick={() => goTo(signInUrl('google'))}>
                {t('auth.signInWithGoogle')}
              </Button>
              <Button variant="ghost" onClick={() => goTo(signInUrl('github'))}>
                {t('auth.signInWithGithub')}
              </Button>
            </div>
          </div>
        ) : (
          <div className="rounded-md border border-stroke-subtle p-4 h-[3.5rem]" aria-busy="true" />
        )}
      </section>

      {status === 'authenticated' && user && (
        <section>
          <h3 className="text-base font-semibold text-content mb-3">
            {t('account.emails.heading')}
          </h3>
          <div className="rounded-md border border-stroke-subtle p-4 flex items-center justify-between gap-3">
            <div>
              <span className="text-sm text-content">{t('account.emails.label')}</span>
              <p className="mt-0.5 text-xs text-content-tertiary">
                {analyticsEnabled
                  ? t('account.emails.hint', { email: user.email })
                  : t('account.emails.needsAnalytics')}
              </p>
            </div>
            <Switch
              checked={analyticsEnabled && emailConsentUserId === user.userId}
              onChange={(enabled) => setEmailConsentUserId(enabled ? user.userId : '')}
              disabled={!analyticsEnabled}
              aria-label={t('account.emails.label')}
            />
          </div>
        </section>
      )}

      {status === 'authenticated' && user && (
        <Fragment key={user.userId}>
          <AssistantProposals />
          <AssistantChanges />
          <ConnectedAssistants />
        </Fragment>
      )}

      <section>
        <h3 className="text-base font-semibold text-content mb-3">{t('account.sync.heading')}</h3>
        <div className="rounded-md border border-stroke-subtle p-4 space-y-2 text-sm text-content-secondary">
          <div className="flex items-center justify-between gap-3">
            <span>{t(`dock.syncStatus${capitalize(sync.state)}` as const)}</span>
            <span className="text-right text-xs text-content-tertiary">
              {sync.lastSyncedAt
                ? t('account.sync.lastSyncedAt', {
                    time: formatRelative(sync.lastSyncedAt, t),
                  })
                : t('account.sync.lastSyncedNever')}
            </span>
          </div>
          {sync.pendingCount > 0 && (
            <div className="text-xs text-content-tertiary">
              {t('account.sync.pendingChanges', { count: sync.pendingCount })}
            </div>
          )}
          {sync.lastError && (
            <div className="text-xs text-error">
              {t('account.sync.errorPrefix', { message: errorText(sync.lastError, t) })}
            </div>
          )}
        </div>
      </section>

      {status === 'authenticated' && (
        <section>
          <Button variant="ghost" onClick={() => void signOut()}>
            {t('account.signOut.button')}
          </Button>
        </section>
      )}

      {status === 'authenticated' && (
        <section className="space-y-3 pt-4 border-t border-stroke-subtle">
          <h3 className="text-base font-semibold text-content">
            {t('account.dangerZone.heading')}
          </h3>
          <p className="text-xs text-content-tertiary">{t('account.deleteAccount.description')}</p>
          <Button variant="danger" onClick={() => void handleDeleteAccount()}>
            {t('account.deleteAccount.button')}
          </Button>
        </section>
      )}

      {signOutDialog}
      {deleteAccountDialog}
    </div>
  );
}

function errorText(error: string | DeviceFailure, t: ReturnType<typeof useTranslation>): string {
  if (typeof error === 'string') return error;
  const kind = t(KIND_LABEL_KEY[error.kind]);
  return error.isDeviceFull
    ? t('account.sync.deviceFull', { kind })
    : t('account.sync.incomplete', { kind });
}

function goTo(url: string): void {
  if (typeof window !== 'undefined') {
    window.location.href = url;
  }
}

function capitalize<T extends string>(s: T): Capitalize<T> {
  return (s.charAt(0).toUpperCase() + s.slice(1)) as Capitalize<T>;
}

function formatRelative(timestamp: number, t: ReturnType<typeof useTranslation>): string {
  const seconds = Math.max(0, Math.floor((Date.now() - timestamp) / 1000));
  if (seconds < 5) return t('account.sync.relativeJustNow');
  if (seconds < 60) return t('account.sync.relativeSeconds', { count: seconds });
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return t('account.sync.relativeMinutes', { count: minutes });
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return t('account.sync.relativeHours', { count: hours });
  const days = Math.floor(hours / 24);
  return t('account.sync.relativeDays', { count: days });
}
