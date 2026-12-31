import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type * as Analytics from '@/shared/analytics/posthog';
import { resetAllStores } from '@/test/testUtils';

const seen = vi.hoisted(() => ({ returnTab: vi.fn(), analytics: vi.fn() }));
vi.mock('./App.tsx', () => ({ default: () => null }));
vi.mock('./shell/lightBoot', () => ({
  runReturnTabBoot: (kind: string) => {
    seen.returnTab(kind);
    return Promise.resolve();
  },
}));
vi.mock('@/shared/analytics/posthog', async (importOriginal) => ({
  ...(await importOriginal<typeof Analytics>()),
  initAnalytics: seen.analytics,
}));

beforeEach(() => {
  resetAllStores();
  vi.clearAllMocks();
  vi.resetModules();
});
afterEach(() => window.history.replaceState(null, '', '/'));

it.each(['paid', 'cancelled'])(
  'gives a tab that comes back from Stripe with %s its own page, and starts no second app',
  async (kind) => {
    window.history.replaceState(null, '', `/designer?supporter=${kind}`);
    await import('./main');
    await vi.waitFor(() => expect(seen.returnTab).toHaveBeenCalledExactlyOnceWith(kind));
    expect(seen.analytics).not.toHaveBeenCalled();
  }
);
