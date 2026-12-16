import { beforeEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_BIN_PARAMS } from '../constants/defaults';
import type { BinParams } from '../types';
import { createDefaultCutout } from '../components/panel/CutoutsSection/cutoutHelpers';
import { findBuildCause, recordCauseSearch } from './findBuildCause';
import type { TriedBuild } from './findBuildCause';
import type { PreviewBuildFailure } from './designPreviewBuild';
import type * as BridgeModule from '@/shared/generation/bridge';

const recordBuildDiagnosis = vi.hoisted(() => vi.fn());
vi.mock('@/shared/generation/bridge', async (importOriginal) => ({
  ...(await importOriginal<typeof BridgeModule>()),
  recordBuildDiagnosis,
}));

const base = DEFAULT_BIN_PARAMS;
const failure: PreviewBuildFailure = {
  error: new Error('BRep failed'),
  kernel: 'occt-wasm',
  draft: false,
};

const params: BinParams = {
  ...base,
  lid: { ...base.lid, enabled: false },
  label: { ...base.label, enabled: false },
  scoop: { ...base.scoop, enabled: false },
  walls: { ...base.walls, enabled: false },
  wallPattern: { ...base.wallPattern, enabled: false },
  handles: { ...base.handles, enabled: true },
  interiorFilletMm: 2,
  cutouts: [createDefaultCutout('p1', 'rectangle', 10, 10, 10, 10)],
};

/** A build that fails while `breaks` holds for the params that it gets. */
function buildsUnless(breaks: (p: BinParams) => boolean) {
  const built: BinParams[] = [];
  const tryBuild = (p: BinParams): Promise<TriedBuild> => {
    built.push(p);
    return Promise.resolve(breaks(p) ? { built: false, failure } : { built: true });
  };
  return { tryBuild, built };
}

const live = (): AbortSignal => new AbortController().signal;
const noStep = (): void => undefined;

beforeEach(() => recordBuildDiagnosis.mockClear());

describe('findBuildCause', () => {
  it('stops at the first build when the same settings build now', async () => {
    const { tryBuild, built } = buildsUnless(() => false);
    const search = await findBuildCause(params, live(), noStep, tryBuild);
    expect(search).toEqual({ cause: { kind: 'builds' }, failure: null });
    expect(built).toHaveLength(1);
  });

  it('names the first feature whose fix builds, after the bin builds with all off', async () => {
    const { tryBuild, built } = buildsUnless((p) => p.interiorFilletMm === 2);
    const search = await findBuildCause(params, live(), noStep, tryBuild);
    expect(search).toEqual({
      cause: { kind: 'culprit', culprit: { kind: 'feature', id: 'interiorFillet' } },
      failure,
    });
    // The first build, all off, then the fillet before the handles.
    expect(built).toHaveLength(3);
  });

  it('names a pocket that breaks the build', async () => {
    const { tryBuild } = buildsUnless((p) => p.cutouts.some((c) => c.id === 'p1' && !c.hidden));
    const search = await findBuildCause(params, live(), noStep, tryBuild);
    expect(search?.cause).toEqual({ kind: 'culprit', culprit: { kind: 'pocket', id: 'p1' } });
  });

  describe('a stored slant that a slide blocks, over a stacking lip that breaks the build', () => {
    const blocked: BinParams = {
      ...params,
      slide: { ...base.slide, enabled: true },
      slant: { angleDeg: 10, side: 'front' },
      base: { ...base.base, stackingLip: true },
    };

    it('tries each removal after the all-off build, which keeps the lip, fails', async () => {
      const { tryBuild } = buildsUnless((p) => p.base.stackingLip);
      const search = await findBuildCause(blocked, live(), noStep, tryBuild);
      expect(search?.cause).toEqual({ kind: 'culprit', culprit: { kind: 'feature', id: 'slide' } });
    });

    it('still blames no feature when no removal builds either', async () => {
      const { tryBuild, built } = buildsUnless(() => true);
      const search = await findBuildCause(blocked, live(), noStep, tryBuild);
      expect(search?.cause).toEqual({ kind: 'base' });
      expect(built).toHaveLength(2 + 4);
    });
  });

  it('blames no feature when the bin fails with every feature off', async () => {
    const { tryBuild, built } = buildsUnless(() => true);
    const search = await findBuildCause(params, live(), noStep, tryBuild);
    expect(search?.cause).toEqual({ kind: 'base' });
    expect(built).toHaveLength(2);
  });

  it('blames no feature when the design turns none on', async () => {
    const bare = {
      ...params,
      handles: { ...params.handles, enabled: false },
      interiorFilletMm: 0,
      cutouts: [],
    };
    const { tryBuild, built } = buildsUnless(() => true);
    const search = await findBuildCause(bare, live(), noStep, tryBuild);
    expect(search?.cause).toEqual({ kind: 'base' });
    expect(built).toHaveLength(1);
  });

  it('finds no one cause when two features break the build together', async () => {
    const { tryBuild } = buildsUnless((p) => p.handles.enabled || p.interiorFilletMm === 2);
    const search = await findBuildCause(params, live(), noStep, tryBuild);
    expect(search?.cause).toEqual({ kind: 'none' });
  });

  it('reports each step before its build, with the total', async () => {
    const steps: [number, number][] = [];
    const { tryBuild } = buildsUnless((p) => p.handles.enabled);
    await findBuildCause(params, live(), (done, total) => steps.push([done, total]), tryBuild);
    // 3 culprits: the first build, all off, the fillet, then the handles.
    expect(steps).toEqual([
      [0, 5],
      [1, 5],
      [2, 5],
      [3, 5],
    ]);
  });

  it('gives null and builds no more once the signal aborts', async () => {
    const controller = new AbortController();
    const { tryBuild: inner, built } = buildsUnless(() => true);
    const tryBuild = async (p: BinParams): Promise<TriedBuild> => {
      const tried = await inner(p);
      if (built.length === 2) controller.abort();
      return tried;
    };
    expect(await findBuildCause(params, controller.signal, noStep, tryBuild)).toBeNull();
    expect(built).toHaveLength(2);
  });
});

describe('recordCauseSearch', () => {
  it('records the feature id, and a pocket only as a pocket', () => {
    recordCauseSearch(params, {
      cause: { kind: 'culprit', culprit: { kind: 'feature', id: 'handles' } },
      failure,
    });
    recordCauseSearch(params, {
      cause: { kind: 'culprit', culprit: { kind: 'pocket', id: 'p1' } },
      failure,
    });
    recordCauseSearch(params, { cause: { kind: 'none' }, failure });
    expect(
      recordBuildDiagnosis.mock.calls.map(([run]) => (run as { cause: string }).cause)
    ).toEqual(['handles', 'pocket', 'none']);
  });

  it('records nothing when the settings built, since nothing failed', () => {
    recordCauseSearch(params, { cause: { kind: 'builds' }, failure: null });
    expect(recordBuildDiagnosis).not.toHaveBeenCalled();
  });
});
