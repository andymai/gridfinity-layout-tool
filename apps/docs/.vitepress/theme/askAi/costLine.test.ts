// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Exchange } from '@/agent/client/session';
import type * as CostLine from './costLine';
import { captureDocsEvent } from '@/shared/analytics/posthog/docsPageViews';

vi.mock('@/shared/analytics/posthog/docsPageViews', () => ({ captureDocsEvent: vi.fn() }));

const exchange = (
  id: number,
  askedToday: number,
  status: Exchange['status'] = 'done'
): Exchange => ({
  id,
  question: 'Which magnets fit?',
  page: '/docs/',
  text: 'Six by two.',
  thinking: '',
  steps: [],
  plans: {},
  status,
  request: null,
  personal: false,
  notice: null,
  applied: false,
  traceId: null,
  feedback: null,
  stored: true,
  askedToday,
});

const supporter = (value: boolean): ReturnType<typeof vi.fn> => {
  const fetchMock = vi.fn().mockResolvedValue(Response.json({ supporter: value }));
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
};

async function load(): Promise<typeof CostLine> {
  vi.resetModules();
  return import('./costLine');
}

beforeEach(() => {
  localStorage.clear();
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.mocked(captureDocsEvent).mockClear();
});

describe('noteCostLines', () => {
  it('follows the first whole answer from the third question of the day, once a week', async () => {
    supporter(false);
    const { costLines, noteCostLines } = await load();
    noteCostLines([exchange(1, 2), exchange(2, 3, 'streaming')]);
    await Promise.resolve();
    expect([...costLines]).toEqual([]);

    noteCostLines([exchange(1, 2), exchange(2, 3)]);
    await vi.waitFor(() => expect([...costLines]).toEqual([2]));

    noteCostLines([exchange(1, 2), exchange(2, 3), exchange(3, 4)]);
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect([...costLines]).toEqual([2]);
  });

  it('shows nothing to a signed-in supporter', async () => {
    const fetchMock = supporter(true);
    const { costLines, noteCostLines } = await load();
    noteCostLines([exchange(1, 3)]);
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect([...costLines]).toEqual([]);
  });
});

describe('countCostLines', () => {
  it('counts a line once, when a closed panel opens on it', async () => {
    supporter(false);
    const { costLines, countCostLines, noteCostLines } = await load();
    const { computed, effectScope, ref, watchEffect } = await import('vue');
    const exchanges = [exchange(1, 2), exchange(2, 3)];
    const open = ref(false);
    const shown = computed(() => open.value);
    const scope = effectScope();
    scope.run(() => watchEffect(() => countCostLines(exchanges, shown.value), { flush: 'sync' }));
    noteCostLines(exchanges);
    await vi.waitFor(() => expect([...costLines]).toEqual([2]));
    expect(captureDocsEvent).not.toHaveBeenCalled();

    open.value = true;
    open.value = false;
    open.value = true;
    scope.stop();
    expect(vi.mocked(captureDocsEvent).mock.calls).toEqual([
      ['ask_ai_support_shown', { source: 'docs_ask_cost_line' }],
    ]);
  });

  it('counts a line that appears while the panel is open', async () => {
    supporter(false);
    const { countCostLines, noteCostLines } = await load();
    const { effectScope, watchEffect } = await import('vue');
    const exchanges = [exchange(2, 3)];
    const scope = effectScope();
    scope.run(() => watchEffect(() => countCostLines(exchanges, true), { flush: 'sync' }));
    expect(captureDocsEvent).not.toHaveBeenCalled();
    noteCostLines(exchanges);
    await vi.waitFor(() => expect(captureDocsEvent).toHaveBeenCalledTimes(1));
    scope.stop();
  });
});
