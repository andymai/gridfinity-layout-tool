// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  EMAIL_CONSENT_STORAGE_KEY,
  getEmailConsentUserId,
  setEmailConsentUserId,
  subscribeEmailConsent,
} from './emailConsent';

beforeEach(() => {
  localStorage.clear();
  vi.restoreAllMocks();
});

describe('emailConsent', () => {
  it('starts with no consent', () => {
    expect(getEmailConsentUserId()).toBe('');
  });

  it('records and withdraws consent for one account', () => {
    setEmailConsentUserId('u1');
    expect(getEmailConsentUserId()).toBe('u1');
    setEmailConsentUserId('');
    expect(localStorage.getItem(EMAIL_CONSENT_STORAGE_KEY)).toBeNull();
  });

  it("reads another tab's write without a cached copy", () => {
    setEmailConsentUserId('u1');
    localStorage.removeItem(EMAIL_CONSENT_STORAGE_KEY);
    expect(getEmailConsentUserId()).toBe('');
  });

  it("notifies on this tab's writes and on other tabs' writes", () => {
    const listener = vi.fn();
    const stop = subscribeEmailConsent(listener);
    setEmailConsentUserId('u1');
    window.dispatchEvent(new StorageEvent('storage', { key: EMAIL_CONSENT_STORAGE_KEY }));
    window.dispatchEvent(new StorageEvent('storage', { key: 'unrelated' }));
    expect(listener).toHaveBeenCalledTimes(2);
    stop();
  });

  it('fails closed when storage rejects the write', () => {
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('quota');
    });
    setEmailConsentUserId('u1');
    expect(getEmailConsentUserId()).toBe('');
  });
});
