// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { PostHog } from 'posthog-js';
import { useSettingsStore } from '@/core/store/settings';
import { useSessionStore } from '@/core/sync/session/useSession';
import { resetAllStores } from '@/test/testUtils';

const setPersonProperties = vi.fn();
const unsetPersonProperties = vi.fn();
const posthog = { setPersonProperties, unsetPersonProperties } as unknown as PostHog;
let instance: PostHog | null = posthog;

vi.mock('./init', () => ({
  getPosthogInstance: () => instance,
}));

import {
  EMAIL_CONTACT_STORAGE_KEY,
  applyEmailContact,
  clearEmailContact,
  startEmailContactSync,
} from './emailContact';

const USER = {
  userId: 'u1',
  provider: 'google' as const,
  email: 'maker@example.com',
  displayName: 'Maker',
};

function setOptIn(value: boolean): void {
  useSettingsStore.getState().updateSetting('productEmailsOptIn', value);
}

beforeEach(() => {
  resetAllStores();
  localStorage.clear();
  instance = posthog;
  setPersonProperties.mockReset();
  unsetPersonProperties.mockReset();
  useSessionStore.setState({ status: 'anonymous', user: null });
});

describe('applyEmailContact', () => {
  it('sends nothing for a reader who never opted in', () => {
    useSessionStore.setState({ status: 'authenticated', user: USER });
    applyEmailContact(posthog, useSessionStore.getState().user);
    expect(setPersonProperties).not.toHaveBeenCalled();
    expect(unsetPersonProperties).not.toHaveBeenCalled();
  });

  it('defaults the opt-in to off', () => {
    expect(useSettingsStore.getState().settings.productEmailsOptIn).toBe(false);
  });

  it('sets the email once a signed-in reader opts in, and only once', () => {
    useSessionStore.setState({ status: 'authenticated', user: USER });
    setOptIn(true);
    applyEmailContact(posthog, useSessionStore.getState().user);
    applyEmailContact(posthog, useSessionStore.getState().user);
    expect(setPersonProperties).toHaveBeenCalledTimes(1);
    expect(setPersonProperties).toHaveBeenCalledWith({
      email: 'maker@example.com',
      name: 'Maker',
      email_opt_in: true,
    });
  });

  it('does not send an email when opted in but signed out', () => {
    setOptIn(true);
    applyEmailContact(posthog, useSessionStore.getState().user);
    expect(setPersonProperties).not.toHaveBeenCalled();
  });
});

describe('startEmailContactSync', () => {
  it('removes the email when the reader opts out', async () => {
    useSessionStore.setState({ status: 'authenticated', user: USER });
    setOptIn(true);
    const stop = await startEmailContactSync(posthog);
    setPersonProperties.mockReset();

    setOptIn(false);

    expect(unsetPersonProperties).toHaveBeenCalledWith(['email', 'name']);
    expect(setPersonProperties).toHaveBeenCalledWith({ email_opt_in: false });
    expect(localStorage.getItem(EMAIL_CONTACT_STORAGE_KEY)).toBe('');
    stop();
  });

  it('removes the email when the reader signs out', async () => {
    useSessionStore.setState({ status: 'authenticated', user: USER });
    setOptIn(true);
    const stop = await startEmailContactSync(posthog);

    useSessionStore.setState({ status: 'anonymous', user: null });

    expect(unsetPersonProperties).toHaveBeenCalledWith(['email', 'name']);
    stop();
  });
});

describe('clearEmailContact', () => {
  it('removes a sent email before analytics stops', () => {
    useSessionStore.setState({ status: 'authenticated', user: USER });
    setOptIn(true);
    applyEmailContact(posthog, useSessionStore.getState().user);

    clearEmailContact();

    expect(unsetPersonProperties).toHaveBeenCalledWith(['email', 'name']);
  });

  it('does nothing when no email was sent', () => {
    clearEmailContact();
    expect(unsetPersonProperties).not.toHaveBeenCalled();
  });
});
