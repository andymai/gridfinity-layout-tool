// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { MetricSample } from './recordMetric';

const mocks = vi.hoisted(() => ({
  init: vi.fn(),
  count: vi.fn(),
  histogram: vi.fn(),
  reset: vi.fn(),
  optOut: vi.fn(),
  analyticsEnabled: true,
}));

vi.mock('posthog-js', () => ({
  default: {
    init: mocks.init,
    capture: vi.fn(),
    get_distinct_id: () => 'visitor',
    reset: vi.fn(),
    opt_out_capturing: mocks.optOut,
    has_opted_out_capturing: () => false,
    metrics: { count: mocks.count, histogram: mocks.histogram, reset: mocks.reset },
  },
}));
vi.mock('@/core/store/settings', () => ({
  useSettingsStore: {
    getState: () => ({ settings: { analyticsEnabled: mocks.analyticsEnabled } }),
  },
}));
vi.mock('./events', () => ({
  updatePersonProperties: vi.fn(),
  getLayoutContext: () => ({}),
  listenForPwaInstall: vi.fn(),
  listenForDisplayModeChanges: vi.fn(),
  captureUtmParameters: vi.fn(),
}));

const DURATION: MetricSample = {
  type: 'histogram',
  name: 'generation.duration',
  value: 420,
  unit: 'ms',
  bounds: [100, 1_000],
  attributes: { kind: 'bin', outcome: 'ok' },
};
const FAILURE: MetricSample = {
  type: 'count',
  name: 'generation.failures',
  value: 1,
  attributes: { kind: 'bin', error_class: 'oom' },
};

async function loaded() {
  const init = await import('./init');
  const { recordMetric } = await import('./recordMetric');
  return { init, recordMetric };
}

async function started() {
  const modules = await loaded();
  modules.init.initAnalytics();
  await vi.waitFor(() => expect(mocks.init).toHaveBeenCalled());
  await modules.init.whenPosthogReady();
  return modules;
}

/** Lets the sends that wait on whenPosthogReady run. */
async function settle(): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, 0));
}

describe('recordMetric', () => {
  beforeEach(() => {
    vi.resetModules();
    mocks.init.mockReset();
    mocks.count.mockReset();
    mocks.histogram.mockReset();
    mocks.reset.mockReset();
    mocks.optOut.mockReset();
    mocks.analyticsEnabled = true;
    vi.stubEnv('DEV', false);
    vi.stubEnv('VITE_PUBLIC_POSTHOG_KEY', 'phc_test');
  });
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('names the service gridfinity-web', async () => {
    await started();

    expect(mocks.init.mock.calls[0]?.[1]).toMatchObject({
      metrics: { serviceName: 'gridfinity-web' },
    });
  });

  it('sends a histogram with its unit, bounds and attributes', async () => {
    const { recordMetric } = await started();
    recordMetric(DURATION);
    await settle();

    expect(mocks.histogram).toHaveBeenCalledWith('generation.duration', 420, {
      unit: 'ms',
      bounds: [100, 1_000],
      attributes: { kind: 'bin', outcome: 'ok' },
    });
  });

  it('sends a counter with its attributes', async () => {
    const { recordMetric } = await started();
    recordMetric(FAILURE);
    await settle();

    expect(mocks.count).toHaveBeenCalledWith('generation.failures', 1, {
      attributes: { kind: 'bin', error_class: 'oom' },
    });
  });

  it('sends a sample recorded before posthog-js loads once it has loaded', async () => {
    const { init, recordMetric } = await loaded();
    init.initAnalytics();
    recordMetric(FAILURE);
    expect(mocks.count).not.toHaveBeenCalled();

    await init.whenPosthogReady();
    await vi.waitFor(() => expect(mocks.count).toHaveBeenCalledTimes(1));
  });

  it('records nothing when the user turned analytics off', async () => {
    const { recordMetric } = await started();
    mocks.analyticsEnabled = false;
    recordMetric(DURATION);
    recordMetric(FAILURE);
    await settle();

    expect(mocks.histogram).not.toHaveBeenCalled();
    expect(mocks.count).not.toHaveBeenCalled();
  });

  it('drops the samples that wait for the next flush when the user opts out', async () => {
    const { init } = await started();
    init.optOutAnalytics();

    expect(mocks.optOut).toHaveBeenCalledTimes(1);
    expect(mocks.reset).toHaveBeenCalledTimes(1);
  });

  it('records nothing in dev, where PostHog never starts', async () => {
    vi.stubEnv('DEV', true);
    const { init, recordMetric } = await loaded();
    init.initAnalytics();
    recordMetric(DURATION);
    recordMetric(FAILURE);
    await settle();

    expect(mocks.init).not.toHaveBeenCalled();
    expect(mocks.histogram).not.toHaveBeenCalled();
    expect(mocks.count).not.toHaveBeenCalled();
  });

  it('never throws when the SDK throws', async () => {
    const { recordMetric } = await started();
    mocks.count.mockImplementation(() => {
      throw new Error('sdk failure');
    });

    expect(() => recordMetric(FAILURE)).not.toThrow();
    await settle();
  });
});
