// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { markCreditsLeave, takeCreditsReturn } from './creditsReturn';

const at = (address: string): void => window.history.replaceState({ designId: 'd-1' }, '', address);

beforeEach(() => {
  sessionStorage.clear();
  at('/');
});
afterEach(() => at('/'));

describe('the way back from the sign-in page and the payment page', () => {
  it('is nothing for a page load like any other', () => {
    expect(takeCreditsReturn()).toBeNull();
  });

  it('knows a payment by the address, and leaves the rest of the address as it is', () => {
    markCreditsLeave({ to: 'payment', had: 3, deep: true });
    at('/designer?id=d-1&credits=bought#top');
    expect(takeCreditsReturn()).toEqual({ from: 'bought', had: 3, deep: true });
    expect(window.location.pathname + window.location.search + window.location.hash).toBe(
      '/designer?id=d-1#top'
    );
    expect(window.history.state).toEqual({ designId: 'd-1' });
    expect(takeCreditsReturn()).toBeNull();
  });

  it.each([
    ['a cancelled payment', 'payment', '/?credits=cancelled', 'notBought'],
    ['the Back button on the payment page', 'payment', '/', 'notBought'],
    ['the sign-in page', 'signIn', '/', 'signIn'],
  ] as const)('knows %s', (_name, to, address, from) => {
    markCreditsLeave({ to, had: 0, deep: false });
    at(address);
    expect(takeCreditsReturn()).toEqual({ from, had: 0, deep: false });
  });

  it('takes a payment without a mark, and drops a broken mark', () => {
    at('/?credits=bought');
    sessionStorage.setItem('gridfinity:ask-ai-credits-left', '{');
    expect(takeCreditsReturn()).toEqual({ from: 'bought', had: 0, deep: false });
    expect(sessionStorage).toHaveLength(0);
  });
});

it('opens Ask AI for a reader who comes back, once the server says that it is on', async () => {
  at('/designer?id=d-1&credits=bought');
  vi.resetModules();
  const store = await import('./askAiStore');
  // At the load of the module, because the designer rewrites the address when it opens the design.
  expect(window.location.search).toBe('?id=d-1');
  vi.stubGlobal('fetch', () => Promise.resolve(Response.json({ enabled: true, resting: false })));
  await store.checkAskAiAvailability();
  expect(store.useAskAiStore.getState()).toMatchObject({
    open: true,
    creditsReturn: { from: 'bought', had: 0, deep: false },
  });
  store.resetAskAiAvailability();
  vi.unstubAllGlobals();
});
