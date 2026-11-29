// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { MetricSample } from './init';

const mocks = vi.hoisted(() => ({
  init: vi.fn(),
  count: vi.fn(),
  histogram: vi.fn(),
  analyticsEnabled: true,
}));

vi.mock('posthog-js', () => ({
  default: {
    init: mocks.init,
    capture: vi.fn(),
    identify: vi.fn(),
    metrics: { count: mocks.count, histogram: mocks.histogram },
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

async function startedInit() {
  const init = await import('./init');
  init.initAnalytics();
  await vi.waitFor(() => expect(mocks.init).toHaveBeenCalled());
  await init.whenPosthogReady();
  return init;
}

describe('recordMetric', () => {
  beforeEach(() => {
    vi.resetModules();
    mocks.init.mockReset();
    mocks.count.mockReset();
    mocks.histogram.mockReset();
    mocks.analyticsEnabled = true;
    vi.stubEnv('DEV', false);
    vi.stubEnv('VITE_PUBLIC_POSTHOG_KEY', 'phc_test');
  });
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('names the service gridfinity-web', async () => {
    await startedInit();

    expect(mocks.init.mock.calls[0]?.[1]).toMatchObject({
      metrics: { serviceName: 'gridfinity-web' },
    });
  });

  it('sends a histogram with its unit, bounds and attributes', async () => {
    const { recordMetric } = await startedInit();
    recordMetric(DURATION);

    expect(mocks.histogram).toHaveBeenCalledWith('generation.duration', 420, {
      unit: 'ms',
      bounds: [100, 1_000],
      attributes: { kind: 'bin', outcome: 'ok' },
    });
  });

  it('sends a counter with its attributes', async () => {
    const { recordMetric } = await startedInit();
    recordMetric(FAILURE);

    expect(mocks.count).toHaveBeenCalledWith('generation.failures', 1, {
      attributes: { kind: 'bin', error_class: 'oom' },
    });
  });

  it('holds samples recorded before posthog-js loads, then sends them', async () => {
    const init = await import('./init');
    init.initAnalytics();
    init.recordMetric(FAILURE);
    expect(mocks.count).not.toHaveBeenCalled();

    await init.whenPosthogReady();
    await vi.waitFor(() => expect(mocks.count).toHaveBeenCalledTimes(1));
  });

  it('records nothing when the user turned analytics off', async () => {
    const { recordMetric } = await startedInit();
    mocks.analyticsEnabled = false;
    recordMetric(DURATION);
    recordMetric(FAILURE);

    expect(mocks.histogram).not.toHaveBeenCalled();
    expect(mocks.count).not.toHaveBeenCalled();
  });

  it('records nothing in dev', async () => {
    const { recordMetric } = await startedInit();
    vi.stubEnv('DEV', true);
    recordMetric(DURATION);
    recordMetric(FAILURE);

    expect(mocks.histogram).not.toHaveBeenCalled();
    expect(mocks.count).not.toHaveBeenCalled();
  });

  it('never throws when the SDK throws', async () => {
    const { recordMetric } = await startedInit();
    mocks.count.mockImplementation(() => {
      throw new Error('sdk failure');
    });

    expect(() => recordMetric(FAILURE)).not.toThrow();
  });
});
