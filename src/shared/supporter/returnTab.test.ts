// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  announceReturn,
  appAddress,
  markingSignInTab,
  markSignInLink,
  onReturn,
  returnKind,
} from './returnTab';

const at = (path: string): void => window.history.replaceState(null, '', path);

/** The browser copies the storage of a tab to the one that it opens. */
function openedForSignIn(): void {
  let copied: [string, string][] = [];
  markingSignInTab(() => (copied = Object.entries(sessionStorage)));
  copied.forEach(([key, value]) => sessionStorage.setItem(key, value));
}

beforeEach(() => {
  sessionStorage.clear();
  at('/');
});
afterEach(() => vi.useRealTimers());

describe('a tab that comes back from a page that the app opened for it', () => {
  it.each([
    ['/?supporter=paid', 'paid'],
    ['/designer?id=d-1&supporter=cancelled', 'cancelled'],
    ['/?supporter=1', null],
    ['/', null],
  ])('knows from %s what happened', (path, kind) => {
    at(path);
    expect(returnKind()).toBe(kind);
  });

  // jsdom keeps the origin, so these are the addresses that a link to this site can carry.
  const FOREIGN = [
    '//evil.example/',
    '//evil.example/designer',
    '/\\\\evil.example/',
    '///evil.example',
  ];

  it.each([...FOREIGN, '/community', '/scan/1', '/designers'])(
    'takes no word for a payment on %s, which Stripe never comes back to',
    (path) => {
      expect(returnKind(new URL(`https://app.test${path}?supporter=paid`))).toBeNull();
    }
  );

  it.each(FOREIGN)('never leads from %s to another site', (path) => {
    const here = new URL(`https://app.test${path}?supporter=paid&id=d-1`);
    expect(new URL(appAddress(here), here).origin).toBe('https://app.test');
  });

  it.each([
    ['/?supporter=paid', '/'],
    ['/designer?id=d-1&supporter=cancelled', '/designer?id=d-1'],
    ['/baseplate/?supporter=paid', '/baseplate/'],
    ['/?supporter=paid&waits=trace', '/'],
  ])('leads from %s to the tool at %s', (path, address) => {
    expect(appAddress(new URL(path, 'https://app.test'))).toBe(address);
  });

  it('knows one time that it was opened to sign in', () => {
    openedForSignIn();
    expect(returnKind()).toBe('signedIn');
    expect(returnKind()).toBeNull();
  });

  it('leaves no mark on the tab that opens it', () => {
    expect(markingSignInTab(() => 'tab')).toBe('tab');
    expect(returnKind()).toBeNull();
  });

  it('keeps the mark while a link opens the tab, and takes it back after that', () => {
    vi.useFakeTimers();
    markSignInLink();
    // The browser follows the link after the click, so the tab gets its copy here.
    const copied = Object.entries(sessionStorage);
    vi.runAllTimers();
    expect(returnKind()).toBeNull();
    copied.forEach(([key, value]) => sessionStorage.setItem(key, value));
    expect(returnKind()).toBe('signedIn');
  });

  it('is a usual visit when the sign-in was long ago', () => {
    vi.useFakeTimers({ now: 0 });
    openedForSignIn();
    vi.setSystemTime(16 * 60_000);
    expect(returnKind()).toBeNull();
  });

  it('tells the other tabs', async () => {
    const heard = vi.fn();
    const stop = onReturn(heard);
    announceReturn('paid');
    await vi.waitFor(() => expect(heard).toHaveBeenCalledExactlyOnceWith('paid'));
    stop();
    announceReturn('cancelled');
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(heard).toHaveBeenCalledTimes(1);
  });
});
