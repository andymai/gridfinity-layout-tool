// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { PostHog } from 'posthog-js';
import { useSettingsStore } from '@/core/store/settings';
import { useSessionStore } from '@/core/sync/session/useSession';
import { resetAllStores } from '@/test/testUtils';

const setPersonProperties = vi.fn();
const unsetPersonProperties = vi.fn();
let optedOut = false;
let sdkDistinctId = 'browser-1';
let storedUserId = 'browser-1';
const posthog = {
  setPersonProperties,
  unsetPersonProperties,
  has_opted_out_capturing: () => optedOut,
  get_distinct_id: () => sdkDistinctId,
} as unknown as PostHog;

vi.mock('./init', () => ({
  getPosthogInstance: () => posthog,
}));

vi.mock('./identity', () => ({
  loadAnalyticsData: () => ({ userId: storedUserId }),
}));

import {
  EMAIL_CONTACT_STORAGE_KEY,
  applyEmailContact,
  clearEmailContact,
  resetEmailContactMemory,
  resyncEmailContact,
  startEmailContactSync,
} from './emailContact';
import { EMAIL_CONSENT_STORAGE_KEY, setEmailConsentUserId } from './emailConsent';

const USER_A = {
  userId: 'a',
  provider: 'google' as const,
  email: 'a@example.com',
  displayName: 'Maker A',
};
const USER_B = { userId: 'b', provider: 'github' as const, email: 'b@example.com' };
const CONTACT_A = { email: 'a@example.com', name: 'Maker A', email_opt_in: true };

function signIn(user: typeof USER_A | typeof USER_B): void {
  useSessionStore.setState({ status: 'authenticated', user });
}

function apply(): void {
  applyEmailContact(posthog, useSessionStore.getState());
}

let stop: (() => void) | null = null;

beforeEach(() => {
  resetAllStores();
  localStorage.clear();
  resetEmailContactMemory();
  optedOut = false;
  sdkDistinctId = 'browser-1';
  storedUserId = 'browser-1';
  setPersonProperties.mockReset();
  unsetPersonProperties.mockReset();
  useSessionStore.setState({ status: 'anonymous', user: null });
});

afterEach(() => {
  stop?.();
  stop = null;
  vi.restoreAllMocks();
});

describe('applyEmailContact', () => {
  it('sends nothing without consent', () => {
    signIn(USER_A);
    apply();
    expect(setPersonProperties).not.toHaveBeenCalled();
    expect(unsetPersonProperties).not.toHaveBeenCalled();
  });

  it('sets the email once for the account that opted in', () => {
    signIn(USER_A);
    setEmailConsentUserId('a');
    apply();
    apply();
    expect(setPersonProperties).toHaveBeenCalledTimes(1);
    expect(setPersonProperties).toHaveBeenCalledWith(CONTACT_A);
  });

  it("does not send another account's email under an earlier account's consent", () => {
    setEmailConsentUserId('a');
    signIn(USER_B);
    apply();
    expect(setPersonProperties).not.toHaveBeenCalled();
  });

  it('waits while the session is still unknown', () => {
    signIn(USER_A);
    setEmailConsentUserId('a');
    apply();

    useSessionStore.setState({ status: 'unknown', user: null });
    apply();

    expect(unsetPersonProperties).not.toHaveBeenCalled();
  });

  it('does not cache a write while capturing is off', () => {
    signIn(USER_A);
    setEmailConsentUserId('a');
    optedOut = true;
    apply();
    expect(setPersonProperties).not.toHaveBeenCalled();

    optedOut = false;
    apply();
    expect(setPersonProperties).toHaveBeenCalledTimes(1);
  });

  it('waits for the new person when the SDK still uses a pruned analytics ID', () => {
    signIn(USER_A);
    setEmailConsentUserId('a');
    storedUserId = '';
    apply();
    expect(setPersonProperties).not.toHaveBeenCalled();

    // The next load identifies the new stable ID.
    resetEmailContactMemory();
    storedUserId = 'browser-2';
    sdkDistinctId = 'browser-2';
    apply();
    expect(setPersonProperties).toHaveBeenCalledWith(CONTACT_A);
  });

  it('removes a stale name when the display name goes away', () => {
    signIn(USER_A);
    setEmailConsentUserId('a');
    apply();

    useSessionStore.setState({
      status: 'authenticated',
      user: { ...USER_A, displayName: undefined },
    });
    apply();

    expect(setPersonProperties).toHaveBeenLastCalledWith({
      email: 'a@example.com',
      email_opt_in: true,
    });
    expect(unsetPersonProperties).toHaveBeenCalledWith(['name']);
  });

  it('sends again to a new analytics ID even when the contact is unchanged', () => {
    signIn(USER_A);
    setEmailConsentUserId('a');
    apply();

    resetEmailContactMemory();
    storedUserId = 'browser-2';
    sdkDistinctId = 'browser-2';
    apply();

    expect(setPersonProperties).toHaveBeenCalledTimes(2);
  });

  it('sends again a contact that an older build cached', () => {
    localStorage.setItem(
      EMAIL_CONTACT_STORAGE_KEY,
      JSON.stringify({ distinctId: 'browser-1', email: USER_A.email, name: USER_A.displayName })
    );
    signIn(USER_A);
    setEmailConsentUserId('a');
    apply();

    expect(setPersonProperties).toHaveBeenCalledWith(CONTACT_A);
  });

  it('removes the email on opt-out when an older build cached the contact', () => {
    localStorage.setItem(
      EMAIL_CONTACT_STORAGE_KEY,
      JSON.stringify({ distinctId: 'browser-1', email: USER_A.email, name: USER_A.displayName })
    );
    signIn(USER_A);
    apply();

    expect(unsetPersonProperties).toHaveBeenCalledWith(['email', 'name']);
  });

  it('removes the email on opt-out after a reload whose storage writes failed', () => {
    const setItem = Storage.prototype.setItem;
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function (
      this: Storage,
      key: string,
      value: string
    ) {
      if (key === EMAIL_CONTACT_STORAGE_KEY) throw new Error('quota');
      setItem.call(this, key, value);
    });
    signIn(USER_A);
    setEmailConsentUserId('a');
    apply();

    resetEmailContactMemory();
    apply();
    setEmailConsentUserId('');
    apply();

    expect(unsetPersonProperties).toHaveBeenCalledWith(['email', 'name']);
  });
});

describe('startEmailContactSync', () => {
  it('removes the email when the account opts out', async () => {
    signIn(USER_A);
    setEmailConsentUserId('a');
    stop = await startEmailContactSync(posthog);
    setPersonProperties.mockReset();

    setEmailConsentUserId('');

    expect(unsetPersonProperties).toHaveBeenCalledWith(['email', 'name']);
    expect(setPersonProperties).toHaveBeenCalledWith({ email_opt_in: false });
    expect(localStorage.getItem(EMAIL_CONTACT_STORAGE_KEY)).toBe('');
  });

  it('removes the email when another tab withdraws consent', async () => {
    signIn(USER_A);
    setEmailConsentUserId('a');
    stop = await startEmailContactSync(posthog);

    localStorage.removeItem(EMAIL_CONSENT_STORAGE_KEY);
    window.dispatchEvent(new StorageEvent('storage', { key: EMAIL_CONSENT_STORAGE_KEY }));

    expect(unsetPersonProperties).toHaveBeenCalledWith(['email', 'name']);
  });

  it('removes the email when the reader signs out', async () => {
    signIn(USER_A);
    setEmailConsentUserId('a');
    stop = await startEmailContactSync(posthog);

    useSessionStore.setState({ status: 'anonymous', user: null });

    expect(unsetPersonProperties).toHaveBeenCalledWith(['email', 'name']);
  });

  it('removes the email when analytics turns off, and restores it after it turns on', async () => {
    signIn(USER_A);
    setEmailConsentUserId('a');
    stop = await startEmailContactSync(posthog);
    setPersonProperties.mockReset();

    useSettingsStore.getState().updateSetting('analyticsEnabled', false);
    expect(unsetPersonProperties).toHaveBeenCalledWith(['email', 'name']);

    optedOut = true;
    useSettingsStore.getState().updateSetting('analyticsEnabled', true);
    optedOut = false;
    resyncEmailContact();

    expect(setPersonProperties).toHaveBeenLastCalledWith(CONTACT_A);
  });
});

describe('clearEmailContact', () => {
  it('removes a sent email before analytics stops', () => {
    signIn(USER_A);
    setEmailConsentUserId('a');
    apply();

    clearEmailContact();

    expect(unsetPersonProperties).toHaveBeenCalledWith(['email', 'name']);
  });

  it('does nothing when no email was sent', () => {
    clearEmailContact();
    expect(unsetPersonProperties).not.toHaveBeenCalled();
  });
});
