import { beforeEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_BIN_PARAMS } from '@/shared/constants/bin';
import type { BinParams, Cutout, ResolvedBaseplateParams } from '@/shared/types/bin';
import type { MetricSample } from '@/shared/analytics/posthog/recordMetric';

const recordMetric = vi.hoisted(() => vi.fn<(sample: MetricSample) => void>());
vi.mock('@/shared/analytics/posthog/recordMetric', () => ({ recordMetric }));

import {
  areaBucket,
  baseplateComplexity,
  binComplexity,
  browserFamily,
  complexityBucket,
  coreBucket,
  kernelTag,
  recordGenerationDuration,
  recordGenerationFailure,
  recordHeapPeak,
  recordQueueWait,
  recordWorkerReset,
} from './generationMetrics';
import type { GenerationTags } from './generationMetrics';

const TAGS: GenerationTags = {
  kind: 'bin',
  stage: 'exact',
  kernel: 'occt',
  size: '5-16',
  complexity: '1-2',
};

const plate = (overrides: Partial<ResolvedBaseplateParams> = {}): ResolvedBaseplateParams => ({
  width: 2,
  depth: 2,
  gridUnitMm: 42,
  magnetHoles: false,
  magnetDiameter: 6.5,
  magnetDepth: 2,
  paddingLeft: 0,
  paddingRight: 0,
  paddingFront: 0,
  paddingBack: 0,
  fractionalEdgeX: 'end',
  fractionalEdgeY: 'end',
  ...overrides,
});

function lastSample(): MetricSample | undefined {
  return recordMetric.mock.calls.at(-1)?.[0];
}

beforeEach(() => {
  recordMetric.mockReset();
});

describe('areaBucket', () => {
  it.each([
    [1, 1, '1'],
    [2, 2, '2-4'],
    [4, 4, '5-16'],
    [5, 5, '17-36'],
    [6, 6, '17-36'],
    [8, 8, '37-64'],
    [12, 12, '65-144'],
    [13, 12, '145+'],
  ])('puts a %s x %s footprint in %s', (width, depth, bucket) => {
    expect(areaBucket(width, depth)).toBe(bucket);
  });

  it('rounds a half-grid footprint up per axis', () => {
    expect(areaBucket(1.5, 1.5)).toBe('2-4');
    expect(areaBucket(0.5, 0.5)).toBe('1');
  });

  it('keeps a missing or broken footprint out of the numeric buckets', () => {
    expect(areaBucket(0, 3)).toBe('none');
    expect(areaBucket(Number.NaN, 3)).toBe('none');
    expect(areaBucket(3, -1)).toBe('none');
  });
});

describe('complexityBucket', () => {
  it.each([
    [0, '0'],
    [1, '1-2'],
    [2, '1-2'],
    [3, '3-5'],
    [5, '3-5'],
    [6, '6-10'],
    [10, '6-10'],
    [11, '11+'],
    [40, '11+'],
  ])('puts %s in %s', (count, bucket) => {
    expect(complexityBucket(count)).toBe(bucket);
  });
});

describe('coreBucket', () => {
  it.each([
    [1, '1-2'],
    [2, '1-2'],
    [4, '3-4'],
    [8, '5-8'],
    [16, '9+'],
  ])('puts %s cores in %s', (cores, bucket) => {
    expect(coreBucket(cores)).toBe(bucket);
  });

  it('says unknown when the browser hides the count', () => {
    expect(coreBucket(undefined)).toBe('unknown');
    expect(coreBucket(0)).toBe('unknown');
    expect(coreBucket(Number.NaN)).toBe('unknown');
  });
});

describe('browserFamily', () => {
  it.each([
    [
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
      'chromium',
    ],
    [
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 Edg/131.0.0.0',
      'chromium',
    ],
    ['Mozilla/5.0 (X11; Linux x86_64; rv:133.0) Gecko/20100101 Firefox/133.0', 'firefox'],
    [
      'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Safari/605.1.15',
      'safari',
    ],
    [
      'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/131.0.6778.73 Mobile/15E148 Safari/604.1',
      'safari',
    ],
    ['curl/8.0', 'other'],
  ])('reads %s as %s', (userAgent, family) => {
    expect(browserFamily(userAgent)).toBe(family);
  });
});

describe('binComplexity', () => {
  const cutout = { id: 'c' } as unknown as Cutout;

  it('counts each cutout and insert', () => {
    const params: BinParams = {
      ...DEFAULT_BIN_PARAMS,
      cutouts: [cutout, cutout],
      inserts: [...DEFAULT_BIN_PARAMS.inserts, ...DEFAULT_BIN_PARAMS.inserts],
    };
    expect(binComplexity(params) - binComplexity(DEFAULT_BIN_PARAMS)).toBe(
      2 + DEFAULT_BIN_PARAMS.inserts.length
    );
  });

  it("counts the lid's cutouts only while the lid is on", () => {
    const lidWith = (enabled: boolean, cutouts: Cutout[]): BinParams => ({
      ...DEFAULT_BIN_PARAMS,
      lid: { ...DEFAULT_BIN_PARAMS.lid, enabled, cutouts },
    });

    expect(binComplexity(lidWith(true, [cutout, cutout, cutout]))).toBe(
      binComplexity(lidWith(true, [])) + 3
    );
    expect(binComplexity(lidWith(false, [cutout, cutout, cutout]))).toBe(
      binComplexity(lidWith(false, []))
    );
  });

  it('counts a texture only on a surface that can carry it', () => {
    const texture = { pattern: 'ribs' } as const;
    const bin = { ...DEFAULT_BIN_PARAMS, wallThickness: 2 };
    const textured = { ...bin, floorTexture: texture, wallTexture: texture };
    expect(binComplexity(textured) - binComplexity(bin)).toBe(2);
    expect(binComplexity({ ...textured, wallThickness: 0.8 }) - binComplexity(bin)).toBe(1);

    const lid = { ...bin.lid, enabled: true, stackableTop: false, topThicknessMm: 2 };
    const withLid = binComplexity({ ...bin, lid });
    expect(binComplexity({ ...bin, lid: { ...lid, texture } }) - withLid).toBe(1);
    const grid = { ...lid, stackableTop: true };
    expect(binComplexity({ ...bin, lid: { ...grid, texture } })).toBe(
      binComplexity({ ...bin, lid: grid })
    );
  });

  it('counts an interior fillet, a lightweight base and each caption', () => {
    const base = binComplexity(DEFAULT_BIN_PARAMS);
    const filleted: BinParams = { ...DEFAULT_BIN_PARAMS, interiorFilletMm: 2 };
    const light: BinParams = {
      ...DEFAULT_BIN_PARAMS,
      base: { ...DEFAULT_BIN_PARAMS.base, lightweight: !DEFAULT_BIN_PARAMS.base.lightweight },
    };
    const captioned: BinParams = {
      ...DEFAULT_BIN_PARAMS,
      surfaceText: { floorText: 'Screws', walls: { front: 'M3', back: ' ' } },
    };

    expect(binComplexity(filleted)).toBe(base + 1);
    expect(Math.abs(binComplexity(light) - base)).toBe(1);
    expect(binComplexity(captioned)).toBe(base + 2);
  });

  it("counts the label tabs' captions only while the tabs are on", () => {
    const captioned = (enabled: boolean): BinParams => ({
      ...DEFAULT_BIN_PARAMS,
      label: { ...DEFAULT_BIN_PARAMS.label, enabled, rowTexts: ['Bolts'] },
      compartments: { ...DEFAULT_BIN_PARAMS.compartments, compartmentTexts: ['Bolts'] },
    });
    const blank = (enabled: boolean): BinParams => ({
      ...DEFAULT_BIN_PARAMS,
      label: { ...DEFAULT_BIN_PARAMS.label, enabled, rowTexts: [] },
      compartments: { ...DEFAULT_BIN_PARAMS.compartments, compartmentTexts: [] },
    });

    expect(binComplexity(captioned(true))).toBe(binComplexity(blank(true)) + 1);
    expect(binComplexity(captioned(false))).toBe(binComplexity(blank(false)));
  });

  it('counts a slant that the generator applies', () => {
    const slanted: BinParams = {
      ...DEFAULT_BIN_PARAMS,
      slant: { side: 'front', angleDeg: 15 },
    };
    expect(binComplexity(slanted)).toBe(binComplexity(DEFAULT_BIN_PARAMS) + 1);
  });

  it('counts a feature only while it is on', () => {
    const on: BinParams = {
      ...DEFAULT_BIN_PARAMS,
      wallPattern: { ...DEFAULT_BIN_PARAMS.wallPattern, enabled: true },
    };
    const off: BinParams = {
      ...DEFAULT_BIN_PARAMS,
      wallPattern: { ...DEFAULT_BIN_PARAMS.wallPattern, enabled: false },
    };
    expect(binComplexity(on) - binComplexity(off)).toBe(1);
  });
});

describe('baseplateComplexity', () => {
  it('counts the optional features that are on', () => {
    expect(baseplateComplexity(plate({ lightweight: false }))).toBe(0);
    expect(
      baseplateComplexity(plate({ lightweight: false, magnetHoles: true, connectorNubs: true }))
    ).toBe(2);
  });

  it('counts the lightweight floor cut, on by default, unless the floor is solid', () => {
    const magnets = { magnetHoles: true, connectorNubs: true };
    expect(complexityBucket(baseplateComplexity(plate({ ...magnets, lightweight: false })))).toBe(
      '1-2'
    );
    expect(complexityBucket(baseplateComplexity(plate(magnets)))).toBe('3-5');
    expect(baseplateComplexity(plate({ ...magnets, solidFloor: true }))).toBe(3);
  });
});

describe('kernelTag', () => {
  it('shortens occt-wasm to occt and keeps the others', () => {
    expect(kernelTag('occt-wasm')).toBe('occt');
    expect(kernelTag('manifold')).toBe('manifold');
    expect(kernelTag('brepkit')).toBe('brepkit');
  });
});

describe('recorders', () => {
  it('records a duration with the request tags, the outcome and the device', () => {
    recordGenerationDuration(TAGS, 'ok', 1234);

    expect(lastSample()).toMatchObject({
      type: 'histogram',
      name: 'generation.duration',
      value: 1234,
      unit: 'ms',
      attributes: {
        ...TAGS,
        outcome: 'ok',
        browser: expect.any(String),
        cores: expect.any(String),
      },
    });
    expect(lastSample()?.bounds).toContain(180_000);
  });

  it('records a failure with its class and no size or complexity', () => {
    recordGenerationFailure(TAGS, 'oom');

    expect(lastSample()).toEqual({
      type: 'count',
      name: 'generation.failures',
      value: 1,
      attributes: {
        kind: 'bin',
        stage: 'exact',
        kernel: 'occt',
        error_class: 'oom',
        browser: expect.any(String),
      },
    });
  });

  it('records the queue wait and the heap by kind and stage only', () => {
    recordQueueWait(TAGS, 80);
    expect(lastSample()).toMatchObject({
      name: 'generation.queue.wait',
      unit: 'ms',
      attributes: { kind: 'bin', stage: 'exact' },
    });

    recordHeapPeak(TAGS, 512 * 1024 * 1024);
    expect(lastSample()).toMatchObject({
      name: 'generation.heap.peak',
      unit: 'bytes',
      attributes: { kind: 'bin', stage: 'exact' },
    });
    expect(lastSample()?.bounds?.at(-1)).toBe(4_294_901_760);
  });

  it('records a worker reset by its reason', () => {
    recordWorkerReset('oom');
    expect(lastSample()).toEqual({
      type: 'count',
      name: 'generation.worker.resets',
      value: 1,
      attributes: { reason: 'oom' },
    });
  });
});
