// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { useToastStore } from '@/core/store/toast';
import { settleChangeLink } from '@/shared/changes/changeLinkFragment';
import { __resetForTests } from '@/shared/pwa/staleRecovery';
import { resetAllStores } from '@/test/testUtils';
import { forgetChangeLinkOpening, openChangeLink } from '@/features/ask-ai/utils/openChangeLink';

beforeEach(() => {
  resetAllStores();
  __resetForTests();
  forgetChangeLinkOpening();
  sessionStorage.clear();
  window.history.replaceState(null, '', '/#changes=v2.abc');
});

afterEach(() => {
  settleChangeLink();
  vi.unstubAllGlobals();
  window.history.replaceState(null, '', '/');
});

it('offers a retry for a link from a newer app when the server does not answer', async () => {
  vi.stubGlobal('fetch', vi.fn<typeof fetch>().mockRejectedValue(new TypeError('Failed to fetch')));

  expect(await openChangeLink('v2.abc', vi.fn())).toEqual({ kind: 'reloading' });

  const { toasts } = useToastStore.getState();
  expect(toasts).toHaveLength(1);
  expect(toasts[0].action?.label).toBe('Try again');
  expect(window.location.hash).toBe('#changes=v2.abc');
});
