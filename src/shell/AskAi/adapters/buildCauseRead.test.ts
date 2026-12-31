import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { prepareDesignChanges } from '@/agent/changes/designChanges';
import {
  BUILD_FEATURE_NAMES,
  findBuildCauseData,
  formatFindBuildCause,
} from '@/agent/contract/buildCause';
import type { BuildCauseFix, FindBuildCauseData } from '@/agent/contract/buildCause';
import { isOk } from '@/core/result';
import { prepareCutoutChanges } from '@/agent/reader/cutoutChanges';
import { saveDesign, useDesignerStore } from '@/features/bin-designer';
import { DEFAULT_BIN_PARAMS } from '@/features/bin-designer/constants/defaults';
import { createDefaultCutout } from '@/features/bin-designer/components/panel/CutoutsSection/cutoutHelpers';
import { closeDesignerDb } from '@/features/bin-designer/storage/DesignerStorage';
import type { BinParams } from '@/features/bin-designer/types';
import {
  buildCulprits,
  culpritOff,
  featureLabelKey,
} from '@/features/bin-designer/utils/buildFeatures';
import type { BuildCulprit, BuildFeatureId } from '@/features/bin-designer/utils/buildFeatures';
import { hostBuilds } from '@/features/bin-designer/utils/buildHost';
import type { TryBuild } from '@/features/bin-designer/utils/findBuildCause';
import { paramsWithStyle } from '@/features/bin-designer/utils/paramWrite';
import en from '@/i18n/locales/en';
import { resolveConstraints } from '@/shared/constraints';
import type { FeatureKey } from '@/shared/constraints';
import { DEFAULT_PULL_TAB } from '@/shared/utils/pullTabPlan';
import { DEFAULT_WALL_LABEL_SLOTS } from '@/shared/utils/wallLabelSlotPlan';
import { resetAllStores } from '@/test/testUtils';
import { causeFix, readBuildCause } from './buildCauseRead';
import { cutoutRules } from './cutoutRules';
import { DESIGN_RULES } from './designerChanges';

type Settings = Record<string, unknown>;

const panel =
  (feature: FeatureKey) =>
  (p: BinParams): BinParams =>
    resolveConstraints(p, { feature, enabled: true }).params;

// Each feature that the search turns off, turned on as its control does.
const ON: Readonly<Record<BuildFeatureId, (p: BinParams) => BinParams>> = {
  lid: (p) => ({ ...p, lid: { ...p.lid, enabled: true } }),
  slide: (p) => ({ ...p, slide: { ...p.slide, enabled: true } }),
  slant: (p) => ({ ...p, slant: { angleDeg: 15, side: 'front' } }),
  lowFront: (p) => ({ ...p, lowFront: { side: 'front', heightMm: 5, angleDeg: 45 } }),
  overhang: (p) => ({ ...p, overhang: { left: 4, right: 0, front: 0, back: 0, feet: false } }),
  interiorFillet: panel('interiorFillet'),
  wallPattern: panel('wallPattern'),
  floorPattern: panel('floorPattern'),
  floorTexture: (p) => ({ ...p, floorTexture: { pattern: 'diamond' } }),
  lidTexture: (p) => ({
    ...p,
    lid: { ...p.lid, enabled: true, topThicknessMm: 2, texture: { pattern: 'diamond' } },
  }),
  wallTexture: (p) => ({ ...p, wallThickness: 2, wallTexture: { pattern: 'diamond' } }),
  handles: panel('handles'),
  wallCutouts: panel('wallCutouts'),
  scoop: panel('scoop'),
  labelTabs: panel('label'),
  pullTab: (p) => ({ ...p, pullTab: { ...DEFAULT_PULL_TAB, enabled: true } }),
  knifeRest: (p) => ({ ...p, knifeRest: { enabled: true } }),
  wallLabelSlots: (p) => ({
    ...p,
    wallLabelSlots: { ...DEFAULT_WALL_LABEL_SLOTS, enabled: true },
  }),
  detachableFeet: panel('base.detachableFeet'),
  lightweight: panel('base.lightweight'),
};
const FEATURE_IDS = Object.keys(ON) as BuildFeatureId[];

const live = (): BinParams => useDesignerStore.getState().params;
const turnOn = (...ids: BuildFeatureId[]): void =>
  useDesignerStore.getState().setParams(ids.reduce((p, id) => ON[id](p), live()));

const failure = { error: new Error('Fuse failed'), kernel: 'occt-wasm', stage: 'exact' } as const;
const failsWhile =
  (broken: (p: BinParams) => boolean): TryBuild =>
  (p) =>
    Promise.resolve(broken(p) ? { built: false, failure } : { built: true });
const read = (tryBuild: TryBuild, signal = new AbortController().signal) =>
  readBuildCause(signal, tryBuild);

function withPocket(id = 'p1'): void {
  const solid = paramsWithStyle(live(), 'solid');
  useDesignerStore.getState().setParams({
    ...solid,
    cutouts: [{ ...createDefaultCutout(id, 'rectangle', 10, 10, 20, 15), label: 'Pliers' }],
  });
}

const setOf = (fix: BuildCauseFix): readonly { path: string; value: unknown }[] => {
  if (fix.tool === 'none') throw new Error(`no fix: ${fix.why}`);
  return fix.set;
};

function deleteDb(name: string): Promise<void> {
  return new Promise((resolve) => {
    const req = indexedDB.deleteDatabase(name);
    req.onsuccess = () => resolve();
    req.onerror = () => resolve();
    req.onblocked = () => resolve();
  });
}

// The mounted bin designer, which the search needs.
let unhost: () => void = () => undefined;

beforeEach(() => {
  unhost = hostBuilds();
  resetAllStores();
  // The designer store keeps its params through resetAllStores.
  useDesignerStore.setState({ itemKind: 'bin', params: { ...DEFAULT_BIN_PARAMS } });
  useDesignerStore.getState().setParams({ width: 3, depth: 2, height: 6 });
});

afterEach(() => {
  unhost();
  vi.useRealTimers();
});

describe('causeFix', () => {
  it.each(FEATURE_IDS)('proposes for %s the design that the Find the cause button writes', (id) => {
    turnOn(id);
    const open = live();
    const culprit: BuildCulprit = { kind: 'feature', id };
    expect(buildCulprits(open)).toContainEqual(culprit);
    const fix = causeFix(open, culprit);
    expect(fix.tool).toBe('propose_design_changes');
    const card = prepareDesignChanges(
      open as unknown as Settings,
      { summary: 'Fix the build', target: 'open', set: setOf(fix) },
      DESIGN_RULES
    );
    if (card.kind !== 'preview') throw new Error(JSON.stringify(card));
    useDesignerStore.getState().setParams(culpritOff(open, culprit));
    expect(card.params).toEqual(live());
    // The server takes the read with this fix.
    const data: FindBuildCauseData = {
      outcome: 'culprit',
      design: 'Bin',
      failure: null,
      culprit: { kind: 'feature', id },
      fix,
    };
    expect(findBuildCauseData.safeParse(data).success).toBe(true);
  });

  it('keeps label slots on sides past the default, where the panel keeps them', () => {
    useDesignerStore.getState().setParams({
      wallLabelSlots: { ...DEFAULT_WALL_LABEL_SLOTS, enabled: true, everyCells: 2 },
    });
    const open = live();
    const culprit: BuildCulprit = { kind: 'feature', id: 'wallLabelSlots' };
    const fix = causeFix(open, culprit);
    expect(setOf(fix)).toEqual([{ path: 'wallLabelSlots.enabled', value: false }]);
    const card = prepareDesignChanges(
      open as unknown as Settings,
      { summary: 'Fix the build', target: 'open', set: setOf(fix) },
      DESIGN_RULES
    );
    if (card.kind !== 'preview') throw new Error(JSON.stringify(card));
    useDesignerStore.getState().setParams(culpritOff(open, culprit));
    expect(card.params).toEqual(live());
  });

  it('names each feature with the label of its control in the panel', () => {
    for (const id of FEATURE_IDS) expect(BUILD_FEATURE_NAMES[id]).toBe(en[featureLabelKey(id)]);
  });

  it('hides a pocket as the button does', () => {
    withPocket();
    const open = live();
    const culprit: BuildCulprit = { kind: 'pocket', id: 'p1' };
    const fix = causeFix(open, culprit);
    expect(fix).toEqual({
      tool: 'propose_cutout_changes',
      set: [{ path: 'p1.hidden', value: true }],
    });
    const card = prepareCutoutChanges(
      open as unknown as Settings,
      { summary: 'Hide it', set: setOf(fix) },
      cutoutRules(DESIGN_RULES)
    );
    if (card.kind !== 'preview') throw new Error(JSON.stringify(card));
    useDesignerStore.getState().setParams(culpritOff(open, culprit));
    expect(card.params.cutouts).toEqual(live().cutouts);
  });

  it('hides an imported text caption as the button does, though its box differs from its text', () => {
    // A hand-written file can store a box that the text does not fill; each write sets it again.
    const caption = { ...createDefaultCutout('t1', 'text', 10, 10, 20, 15), label: 'Pliers' };
    useDesignerStore.getState().setParams({
      ...paramsWithStyle(live(), 'solid'),
      cutouts: [{ ...caption, width: caption.width + 30, depth: caption.depth + 6 }],
    });
    const open = live();
    const culprit: BuildCulprit = { kind: 'pocket', id: 't1' };
    const card = prepareCutoutChanges(
      open as unknown as Settings,
      { summary: 'Hide it', set: setOf(causeFix(open, culprit)) },
      cutoutRules(DESIGN_RULES)
    );
    if (card.kind !== 'preview') throw new Error(JSON.stringify(card));
    useDesignerStore.getState().setParams(culpritOff(open, culprit));
    expect(card.params.cutouts).toEqual(live().cutouts);
  });
});

describe('readBuildCause', () => {
  it('names the feature that breaks the build, with its fix and the first failure', async () => {
    turnOn('handles', 'wallPattern');
    const data = await read(failsWhile((p) => p.handles.enabled));
    expect(data).toEqual({
      outcome: 'culprit',
      design: useDesignerStore.getState().designName,
      failure: 'Fuse failed',
      culprit: { kind: 'feature', id: 'handles' },
      fix: { tool: 'propose_design_changes', set: [{ path: 'handles.enabled', value: false }] },
    });
    expect(findBuildCauseData.safeParse(data).success).toBe(true);
    const text = formatFindBuildCause(data);
    expect(text).toContain('It builds with Handles off, so turning Handles off fixes the build.');
    expect(text).toContain(
      'call propose_design_changes with target open and set [{"path":"handles.enabled","value":false}]'
    );
  });

  it('names a pocket by its id, shape and label, and hides it', async () => {
    withPocket();
    const data = await read(failsWhile((p) => p.cutouts.some((c) => c.hidden !== true)));
    expect(data).toMatchObject({
      outcome: 'culprit',
      culprit: { kind: 'pocket', id: 'p1', shape: 'rectangle', label: 'Pliers' },
      fix: { tool: 'propose_cutout_changes', set: [{ path: 'p1.hidden', value: true }] },
    });
    expect(findBuildCauseData.safeParse(data).success).toBe(true);
    expect(formatFindBuildCause(data)).toContain(
      'call propose_cutout_changes with set [{"path":"p1.hidden","value":true}]'
    );
  });

  it('tells a design that builds now, a base that fails, and features that fail together', async () => {
    turnOn('handles', 'wallPattern');
    const design = useDesignerStore.getState().designName;
    expect(await read(failsWhile(() => false))).toEqual({ outcome: 'builds', design });
    expect(await read(failsWhile(() => true))).toEqual({
      outcome: 'base',
      design,
      failure: 'Fuse failed',
    });
    const both = await read(failsWhile((p) => p.handles.enabled || p.wallPattern.enabled));
    expect(both).toEqual({ outcome: 'none', design, failure: 'Fuse failed' });
  });

  it('names a pocket that the pocket tools cannot name, with no fix to call', async () => {
    // An imported design can hold such an id.
    withPocket('pocket.1');
    const data = await read(failsWhile((p) => p.cutouts.some((c) => c.hidden !== true)));
    expect(data).toMatchObject({
      outcome: 'culprit',
      culprit: { kind: 'pocket', id: null, shape: 'rectangle', label: 'Pliers' },
      fix: { tool: 'none', why: 'pocketId' },
    });
    expect(findBuildCauseData.safeParse(data).success).toBe(true);
    const text = formatFindBuildCause(data);
    expect(text).toContain('Its id is one that propose_cutout_changes cannot name.');
    expect(text).not.toContain('one Undo reverts it');
  });

  it('proposes no fix on a variant, whose parent sets its settings, as the panel has it', async () => {
    closeDesignerDb();
    await deleteDb('gridfinity-designer-v1');
    const design = { params: live(), thumbnail: null, exportFileNameConfig: null };
    const parent = await saveDesign({ ...design, name: 'Parent' });
    if (!isOk(parent)) throw new Error('no parent');
    const variant = await saveDesign({ ...design, name: 'Variant', variantOf: parent.value.id });
    if (!isOk(variant)) throw new Error('no variant');
    turnOn('handles');
    const fails = failsWhile((p) => p.handles.enabled);

    useDesignerStore.setState({ currentDesignId: variant.value.id });
    const data = await read(fails);
    expect(data).toMatchObject({
      outcome: 'culprit',
      culprit: { kind: 'feature', id: 'handles' },
      fix: { tool: 'none', why: 'variant' },
    });
    expect(findBuildCauseData.safeParse(data).success).toBe(true);
    expect(formatFindBuildCause(data)).toContain('The fix goes on the parent design.');

    useDesignerStore.setState({ currentDesignId: parent.value.id });
    expect(await read(fails)).toMatchObject({ fix: { tool: 'propose_design_changes' } });
    closeDesignerDb();
    await deleteDb('gridfinity-designer-v1');
  });

  it('drops a cause that a design change outdates after the search ends', async () => {
    turnOn('handles', 'wallPattern');
    const late: TryBuild = (p) => {
      const tried = Promise.resolve(
        p.handles.enabled ? { built: false as const, failure } : { built: true as const }
      );
      // On the trial that finds Handles: the edit lands after the search's last
      // check of its signal, and before the read goes on.
      if (!p.handles.enabled && p.wallPattern.enabled) {
        void tried.then(() =>
          queueMicrotask(() => useDesignerStore.getState().setParams({ height: 7 }))
        );
      }
      return tried;
    };
    expect(await read(late)).toMatchObject({ outcome: 'stopped', why: 'changed' });
  });

  it('has no design to test outside a bin', async () => {
    useDesignerStore.setState({ itemKind: 'toolRack' });
    const tryBuild = vi.fn(failsWhile(() => true));
    expect(await read(tryBuild)).toEqual({ outcome: 'noDesign' });
    expect(tryBuild).not.toHaveBeenCalled();
  });

  it('stops when the design changes during the search, and on the time limit', async () => {
    turnOn('handles');
    const edited: TryBuild = (p, signal) => {
      useDesignerStore.getState().setParams({ height: 7 });
      expect(signal.aborted).toBe(true);
      return Promise.resolve({ built: false, failure });
    };
    expect(await read(edited)).toMatchObject({ outcome: 'stopped', why: 'changed' });

    // Another design opens with no write to the bin's settings.
    const opened: TryBuild = (_p, signal) => {
      const { params } = useDesignerStore.getState();
      useDesignerStore.getState().newDesign('toolRack');
      expect(useDesignerStore.getState().params).toBe(params);
      expect(signal.aborted).toBe(true);
      return Promise.resolve({ built: false, failure });
    };
    expect(await read(opened)).toMatchObject({ outcome: 'stopped', why: 'changed' });
    useDesignerStore.setState({ itemKind: 'bin' });

    // The first save of the same design gives it an id, and the search goes on.
    const saved: TryBuild = (_p, signal) => {
      useDesignerStore.setState({ currentDesignId: 'saved-design', saveStatus: 'saved' });
      expect(signal.aborted).toBe(false);
      return Promise.resolve({ built: true });
    };
    expect(await read(saved)).toMatchObject({ outcome: 'builds' });

    // The reader leaves the bin designer, which builds nothing more.
    const left: TryBuild = (_p, signal) => {
      unhost();
      expect(signal.aborted).toBe(true);
      return Promise.resolve({ built: false, failure });
    };
    expect(await read(left)).toMatchObject({ outcome: 'stopped', why: 'closed' });
    const never = vi.fn(left);
    expect(await read(never)).toMatchObject({ outcome: 'stopped', why: 'closed' });
    expect(never).not.toHaveBeenCalled();
    unhost = hostBuilds();

    vi.useFakeTimers();
    const slow: TryBuild = (_p, signal) =>
      new Promise((resolve) => {
        signal.addEventListener('abort', () => resolve({ built: false, failure }));
      });
    const timed = read(slow);
    await vi.advanceTimersByTimeAsync(10 * 60_000);
    expect(await timed).toMatchObject({ outcome: 'stopped', why: 'timeLimit' });
  });

  it("rejects on the reader's Stop, and ends the builds that it runs", async () => {
    turnOn('handles');
    const stop = new AbortController();
    const signals: AbortSignal[] = [];
    const stopped: TryBuild = (_p, signal) => {
      signals.push(signal);
      stop.abort();
      return Promise.resolve({ built: false, failure });
    };
    await expect(read(stopped, stop.signal)).rejects.toThrow('stopped');
    expect(signals.map((signal) => signal.aborted)).toEqual([true]);
  });
});
