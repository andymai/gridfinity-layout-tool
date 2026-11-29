// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { PostHog } from 'posthog-js';
import { useSettingsStore } from '@/core/store/settings';
import { useSessionStore } from '@/core/sync/session/useSession';
import { resetAllStores } from '@/test/testUtils';

const setPersonProperties = vi.fn();
const unsetPersonProperties = vi.fn();
let optedOut = false;
const posthog = {
  setPersonProperties,
  unsetPersonProperties,
  has_opted_out_capturing: () => optedOut,
} as unknown as PostHog;

vi.mock('./init', () => ({
  getPosthogInstance: () => posthog,
}));

import {
  EMAIL_CONTACT_STORAGE_KEY,
  applyEmailContact,
  clearEmailContact,
  resetEmailContactMemory,
  resyncEmailContact,
  startEmailContactSync,
} from './emailContact';

const USER_A = {
  userId: 'a',
  provider: 'google' as const,
  email: 'a@example.com',
  displayName: 'Maker A',
};
const USER_B = { userId: 'b', provider: 'github' as const, email: 'b@example.com' };

function optIn(userId: string): void {
  useSettingsStore.getState().updateSetting('productEmailsOptInUserId', userId);
}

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
  it('defaults to no consent, and sends nothing without it', () => {
    expect(useSettingsStore.getState().settings.productEmailsOptInUserId).toBe('');
    signIn(USER_A);
    apply();
    expect(setPersonProperties).not.toHaveBeenCalled();
    expect(unsetPersonProperties).not.toHaveBeenCalled();
  });

  it('sets the email once for the account that opted in', () => {
    signIn(USER_A);
    optIn('a');
    apply();
    apply();
    expect(setPersonProperties).toHaveBeenCalledTimes(1);
    expect(setPersonProperties).toHaveBeenCalledWith({
      email: 'a@example.com',
      name: 'Maker A',
      email_opt_in: true,
    });
  });

  it("does not send another account's email under an earlier account's consent", () => {
    optIn('a');
    signIn(USER_B);
    apply();
    expect(setPersonProperties).not.toHaveBeenCalled();
  });

  it('waits while the session is still unknown', () => {
    signIn(USER_A);
    optIn('a');
    apply();
    setPersonProperties.mockReset();

    useSessionStore.setState({ status: 'unknown', user: null });
    apply();

    expect(unsetPersonProperties).not.toHaveBeenCalled();
  });

  it('does not cache a write while capturing is off', () => {
    signIn(USER_A);
    optIn('a');
    optedOut = true;
    apply();
    expect(setPersonProperties).not.toHaveBeenCalled();

    optedOut = false;
    apply();
    expect(setPersonProperties).toHaveBeenCalledTimes(1);
  });

  it('still removes the email after a failed storage write', () => {
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('quota');
    });
    signIn(USER_A);
    optIn('a');
    apply();

    optIn('');
    apply();

    expect(unsetPersonProperties).toHaveBeenCalledWith(['email', 'name']);
  });
});

describe('startEmailContactSync', () => {
  it('removes the email when the account opts out', async () => {
    signIn(USER_A);
    optIn('a');
    stop = await startEmailContactSync(posthog);
    setPersonProperties.mockReset();

    optIn('');

    expect(unsetPersonProperties).toHaveBeenCalledWith(['email', 'name']);
    expect(setPersonProperties).toHaveBeenCalledWith({ email_opt_in: false });
    expect(localStorage.getItem(EMAIL_CONTACT_STORAGE_KEY)).toBe('');
  });

  it('removes the email when the reader signs out', async () => {
    signIn(USER_A);
    optIn('a');
    stop = await startEmailContactSync(posthog);

    useSessionStore.setState({ status: 'anonymous', user: null });

    expect(unsetPersonProperties).toHaveBeenCalledWith(['email', 'name']);
  });

  it('removes the email when analytics turns off, and restores it after it turns on', async () => {
    signIn(USER_A);
    optIn('a');
    stop = await startEmailContactSync(posthog);
    setPersonProperties.mockReset();

    useSettingsStore.getState().updateSetting('analyticsEnabled', false);
    expect(unsetPersonProperties).toHaveBeenCalledWith(['email', 'name']);

    optedOut = true;
    useSettingsStore.getState().updateSetting('analyticsEnabled', true);
    optedOut = false;
    resyncEmailContact();

    expect(setPersonProperties).toHaveBeenLastCalledWith({
      email: 'a@example.com',
      name: 'Maker A',
      email_opt_in: true,
    });
  });
});

describe('clearEmailContact', () => {
  it('removes a sent email before analytics stops', () => {
    signIn(USER_A);
    optIn('a');
    apply();

    clearEmailContact();

    expect(unsetPersonProperties).toHaveBeenCalledWith(['email', 'name']);
  });

  it('does nothing when no email was sent', () => {
    clearEmailContact();
    expect(unsetPersonProperties).not.toHaveBeenCalled();
  });
});
