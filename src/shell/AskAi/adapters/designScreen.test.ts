import { afterEach, describe, expect, it, vi } from 'vitest';
import { useLabsStore } from '@/core/store';
import { createDefaultCutout } from '@/features/bin-designer/components/panel/CutoutsSection/cutoutHelpers';
import { DESIGNER_CONSTRAINTS } from '@/features/bin-designer/constants/gridfinity';
import { useDesignerStore } from '@/features/bin-designer/store';
import type { DesignerState } from '@/features/bin-designer/types/designerState';
import type { GenerationResult } from '@/features/bin-designer/types/generation';
import { designScreen, DESIGN_SCREEN_LIMITS } from '@/agent/contract/designScreen';
import { binParts } from '@/features/bin-designer/utils/partRegions';
import * as i18n from '@/i18n';
import en from '@/i18n/locales/en';
import { designOnScreen, designScreenOf } from './designScreen';

type ScreenState = Pick<DesignerState, 'params' | 'generation' | 'wasmStatus' | 'ui'>;

const NOZZLE = 0.4;

const built = (mesh: Partial<GenerationResult>, over: Partial<ScreenState> = {}): ScreenState => {
  const live = useDesignerStore.getState();
  return {
    params: live.params,
    ui: live.ui,
    wasmStatus: 'ready',
    ...over,
    generation: {
      ...live.generation,
      status: 'complete',
      epoch: 4,
      builtEpoch: 4,
      mesh: {
        vertices: null,
        normals: null,
        indices: null,
        edgeVertices: null,
        error: null,
        timingMs: 0,
        ...mesh,
      },
    },
  };
};

const failed = (error: string, wasmStatus: ScreenState['wasmStatus'] = 'ready'): ScreenState => {
  const state = built({ error });
  return { ...state, wasmStatus, generation: { ...state.generation, status: 'error' } };
};

// An engine state before any build: the preview shows it alone.
const fresh = (wasmStatus: ScreenState['wasmStatus']): ScreenState => {
  const state = built({}, { wasmStatus });
  return { ...state, generation: { ...state.generation, status: 'idle', builtEpoch: -1 } };
};

// The worker cuts STL imprints only into a solid body.
const withBase = (base: Partial<ScreenState['params']['base']>): Partial<ScreenState> => {
  const { params } = useDesignerStore.getState();
  return { params: { ...params, base: { ...params.base, ...base } } };
};
const solid = withBase({ solid: true });

describe('designScreenOf', () => {
  it('reads a current build with no warnings as built', () => {
    const screen = designScreenOf(built({}), NOZZLE);
    expect(screen).toMatchObject({ build: 'built', failure: null, warnings: [], moreWarnings: 0 });
    expect(designScreen.safeParse(screen).success).toBe(true);
  });

  it('names a failed build with the message that the preview shows', () => {
    const screen = designScreenOf(failed('Compartment check failed: cell 3'), NOZZLE);
    expect(screen.build).toBe('failed');
    expect(screen.failure).toEqual({ message: 'Compartment check failed: cell 3', engine: false });
  });

  describe('an engine that does not load, which the preview shows before any build', () => {
    it('reads an engine that failed to load as a failed build that no setting causes', () => {
      expect(designScreenOf(fresh('error'), NOZZLE)).toMatchObject({
        build: 'failed',
        failure: { message: 'The 3D engine failed to load.', engine: true },
      });
    });

    it('reads a browser that cannot run the engine the same way, also over a failed build', () => {
      expect(designScreenOf(failed('Fuse failed', 'unsupported'), NOZZLE).failure).toEqual({
        message: 'This browser cannot run the 3D engine.',
        engine: true,
      });
    });

    it('reads an engine that still loads as building', () => {
      expect(designScreenOf(fresh('loading'), NOZZLE)).toMatchObject({
        build: 'building',
        failure: null,
      });
    });
  });

  it('reads an edit after a failed build as building, not as the old failure', () => {
    const state = failed('Fuse failed');
    const edited = {
      ...state,
      generation: { ...state.generation, epoch: state.generation.epoch + 1 },
    };
    expect(designScreenOf(edited, NOZZLE)).toMatchObject({ build: 'building', failure: null });
  });

  it('gives no warnings while the build of an edit waits, though the last build completed', () => {
    const state = built({ labelTextOverflow: [{ scope: 'compartment', index: 1 }] });
    const waiting = { ...state, generation: { ...state.generation, epoch: 5 } };
    expect(designScreenOf(waiting, NOZZLE)).toMatchObject({ build: 'building', warnings: [] });
  });

  it('names each caption that the build drops, with the depth that prints it', () => {
    const screen = designScreenOf(
      built({
        labelTextOverflow: [
          { scope: 'compartment', index: 0, tooShort: true, fitsAtDepthMm: 16 },
          { scope: 'compartment', index: 2 },
        ],
      }),
      NOZZLE
    );
    expect(screen.warnings).toEqual([
      {
        code: 'captionDropped',
        scope: 'compartment',
        index: 0,
        host: 'tab',
        tooShort: true,
        fitsAtDepthMm: 16,
      },
      {
        code: 'captionDropped',
        scope: 'compartment',
        index: 2,
        host: 'tab',
        tooShort: false,
        fitsAtDepthMm: null,
      },
    ]);
  });

  it('names the STL imprint pockets that a build leaves out for a missing file, first and capped', () => {
    const ids = Array.from({ length: DESIGN_SCREEN_LIMITS.POCKET_IDS + 2 }, (_, i) => `m${i}`);
    const screen = designScreenOf(
      built(
        { pendingCutouts: ids, labelTextOverflow: [{ scope: 'compartment', index: 0 }] },
        solid
      ),
      NOZZLE
    );
    expect(screen.warnings[0]).toEqual({
      code: 'meshFilesPending',
      ids: ids.slice(0, DESIGN_SCREEN_LIMITS.POCKET_IDS),
      total: ids.length,
    });
    expect(screen.warnings[1]).toMatchObject({ code: 'captionDropped' });
    expect(designScreen.safeParse(screen).success).toBe(true);
  });

  it('cuts a long pocket id as read_my_cutouts does, so the read still passes its schema', () => {
    const long = 'p'.repeat(70);
    const screen = designScreenOf(built({ pendingCutouts: [long] }, solid), NOZZLE);
    expect(screen.warnings).toEqual([
      { code: 'meshFilesPending', ids: [long.slice(0, 64)], total: 1 },
    ]);
    expect(designScreen.safeParse(screen).success).toBe(true);
  });

  it('names pending pockets only on a body that cuts STL imprints, as a base-only tile does', () => {
    const pending = { pendingCutouts: ['m1'] };
    const tile = designScreenOf(built(pending, withBase({ tile: true })), NOZZLE);
    expect(tile.warnings).toEqual([{ code: 'meshFilesPending', ids: ['m1'], total: 1 }]);
    const flatTile = withBase({ tile: true, style: 'flat' });
    expect(designScreenOf(built(pending, flatTile), NOZZLE).warnings).toEqual([]);
    expect(designScreenOf(built(pending, withBase({ solid: false })), NOZZLE).warnings).toEqual([]);
  });

  it('names a label plate as the host of a dropped caption in socket mode', () => {
    const { params } = useDesignerStore.getState();
    const socket = { ...params, label: { ...params.label, mode: 'socket' as const } };
    const screen = designScreenOf(
      built({ labelTextOverflow: [{ scope: 'compartment', index: 1 }] }, { params: socket }),
      NOZZLE
    );
    expect(screen.warnings).toEqual([
      expect.objectContaining({ code: 'captionDropped', index: 1, host: 'plate' }),
    ]);
  });

  it('warns of thin strokes only below what the nozzle prints, as the type panel does', () => {
    const at = (minStemMm: number) =>
      designScreenOf(built({ typeStem: { minStemMm, fontSizeMm: 3.7, atRoom: true } }), NOZZLE)
        .warnings;
    expect(at(0.81)).toEqual([]);
    expect(at(0.32)).toEqual([
      { code: 'thinStrokes', minStemMm: 0.32, printableStemMm: 0.8, fontSizeMm: 3.7, atRoom: true },
    ]);
  });

  it('says why a tray that is on is not built', () => {
    const { params } = useDesignerStore.getState();
    const withTray = (enabled: boolean, height: number) =>
      designScreenOf(
        built({}, { params: { ...params, height, slide: { ...params.slide, enabled } } }),
        NOZZLE
      );
    const short = withTray(true, 3);
    expect(short.warnings).toEqual([
      {
        code: 'slideTrayMissing',
        reason: 'This bin is too short for the rail drop. Reduce the drop or make the bin taller.',
      },
    ]);
    expect(designScreen.safeParse(short).success).toBe(true);
    expect(withTray(true, 6).warnings).toEqual([]);
    expect(withTray(false, 3).warnings).toEqual([]);
  });

  it('keeps the stroke warning when the caption list passes the cap', () => {
    const many = Array.from({ length: 40 }, (_, index) => ({
      scope: 'compartment' as const,
      index,
    }));
    const screen = designScreenOf(
      built({ labelTextOverflow: many, typeStem: { minStemMm: 0.2, fontSizeMm: 3 } }),
      NOZZLE
    );
    expect(screen.warnings).toHaveLength(DESIGN_SCREEN_LIMITS.WARNINGS);
    expect(screen.warnings[0]?.code).toBe('thinStrokes');
    expect(screen.moreWarnings).toBe(41 - DESIGN_SCREEN_LIMITS.WARNINGS);
    expect(designScreen.safeParse(screen).success).toBe(true);
  });
});

describe('designOnScreen', () => {
  it('hints a failed build, also from an engine that did not load', () => {
    expect(designOnScreen(failed('Fuse failed'), NOZZLE)).toBe('failedBuild');
    expect(designOnScreen(fresh('unsupported'), NOZZLE)).toBe('failedBuild');
    expect(designOnScreen(fresh('error'), NOZZLE)).toBe('failedBuild');
  });

  it('hints the warnings of the current build only', () => {
    const dropped = built({ labelTextOverflow: [{ scope: 'row', index: 0 }] });
    expect(designOnScreen(dropped, NOZZLE)).toBe('warnings');
    const waiting = { ...dropped, generation: { ...dropped.generation, epoch: 5 } };
    expect(designOnScreen(waiting, NOZZLE)).toBeUndefined();
    expect(designOnScreen(fresh('loading'), NOZZLE)).toBeUndefined();
  });

  it('gives no hint for an edit after a failed build, which reads as building', () => {
    const state = failed('Fuse failed');
    const edited = {
      ...state,
      generation: { ...state.generation, epoch: state.generation.epoch + 1 },
    };
    expect(designOnScreen(edited, NOZZLE)).toBeUndefined();
  });

  it('gives no hint for what only the preview leaves out, nor for a clean build', () => {
    const plates = built({ labelPlates: { plates: [], omittedCount: 3 } });
    expect(designScreenOf(plates, NOZZLE).warnings).toEqual([
      { code: 'platesNotPreviewed', shown: 0, total: 3 },
    ]);
    expect(designOnScreen(plates, NOZZLE)).toBeUndefined();
    expect(designOnScreen(built({ pendingCutouts: ['m1'] }, solid), NOZZLE)).toBeUndefined();
    expect(designOnScreen(built({}), NOZZLE)).toBeUndefined();
  });
});

function setSlideFlag(enabled: boolean): void {
  useLabsStore.setState((s) => ({
    preferences: {
      ...s.preferences,
      enabledFeatures: { ...s.preferences.enabledFeatures, sliding_tray: enabled },
    },
  }));
}

describe('the locked list', () => {
  afterEach(() => {
    setSlideFlag(false);
    vi.restoreAllMocks();
  });

  it('names each control that the panel locks, with its reason in English', () => {
    setSlideFlag(false);
    const screen = designScreenOf(built({}), NOZZLE);
    expect(screen.locked).toEqual([
      { control: 'knifeRest.enabled', reason: en['binDesigner.knifeRest.needsSlots'] },
    ]);
    expect(designScreen.safeParse(screen).success).toBe(true);
  });

  it('names the slide tray lock only while its labs feature is on', () => {
    const params = { ...useDesignerStore.getState().params, style: 'slotted' as const };
    const screen = () => designScreenOf(built({}, { params }), NOZZLE);
    setSlideFlag(true);
    expect(screen().locked).toContainEqual({
      control: 'slide.enabled',
      reason: en['binDesigner.slideTray.unavailable.slotConflict'],
    });
    setSlideFlag(false);
    const controls = screen().locked?.map((lock) => lock.control);
    expect(controls).not.toContain('slide.enabled');
  });

  it('reads the locks from the settings, whatever the build', () => {
    const locked = designScreenOf(built({}), NOZZLE).locked;
    expect(designScreenOf(failed('Fuse failed'), NOZZLE).locked).toEqual(locked);
    expect(designScreenOf(fresh('loading'), NOZZLE).locked).toEqual(locked);
  });

  it('keeps the shape control live on a large bin while the shape editor is open', () => {
    const live = useDesignerStore.getState();
    const params = { ...live.params, width: DESIGNER_CONSTRAINTS.MAX_PATTERN_DIMENSION + 1 };
    const shape = (shapeEditorOpen: boolean) =>
      designScreenOf(
        built({}, { params, ui: { ...live.ui, shapeEditorOpen } }),
        NOZZLE
      ).locked?.find((lock) => lock.control === 'cellMask');
    expect(shape(false)?.reason).toBe(
      en['binDesigner.size.customShapeNeedsSmallBin'].replace(
        '{max}',
        String(DESIGNER_CONSTRAINTS.MAX_PATTERN_DIMENSION)
      )
    );
    expect(shape(true)).toBeUndefined();
  });

  it('clips a reason to the schema bound', () => {
    vi.spyOn(i18n, 'getEnglishText').mockReturnValue('x'.repeat(DESIGN_SCREEN_LIMITS.REASON + 50));
    const screen = designScreenOf(built({}), NOZZLE);
    expect(screen.locked?.[0]?.reason).toHaveLength(DESIGN_SCREEN_LIMITS.REASON);
    expect(designScreen.safeParse(screen).success).toBe(true);
  });
});

describe('the selected part', () => {
  const withPart = (selectedPartKey: string | null, over: Partial<ScreenState['params']> = {}) => {
    const { params, ui } = useDesignerStore.getState();
    const compartments = { ...params.compartments, cols: 3, rows: 2, cells: [0, 1, 1, 2, 3, 4] };
    const screen = designScreenOf(
      built({}, { params: { ...params, compartments, ...over }, ui: { ...ui, selectedPartKey } }),
      NOZZLE
    );
    expect(designScreen.safeParse(screen).success).toBe(true);
    return screen.selected;
  };

  it('has the name that the app shows, and the id that the settings have', () => {
    expect(withPart('compartment:1')).toEqual({
      name: 'Compartment 5',
      compartments: [{ id: 1, columns: [2, 3], rows: [1, 1] }],
      pockets: [],
    });
    expect(withPart('divider:y:1:0')).toEqual({
      name: 'Divider',
      compartments: [
        { id: 0, columns: [1, 1], rows: [1, 1] },
        { id: 1, columns: [2, 3], rows: [1, 1] },
      ],
      pockets: [],
    });
    expect(withPart('wall:front')).toEqual({ name: 'Front wall', compartments: [], pockets: [] });
  });

  it('has the pockets as read_my_cutouts names them', () => {
    const cutout = createDefaultCutout('c'.repeat(80), 'rectangle', 5, 5, 10, 10);
    const { params } = useDesignerStore.getState();
    const selected = withPart(`cutout:${cutout.id}`, {
      style: 'solid',
      base: { ...params.base, solid: true },
      cutouts: [{ ...cutout, name: 'n'.repeat(80) }],
    });
    expect(selected?.pockets).toEqual(['c'.repeat(64)]);
    expect(selected?.name).toHaveLength(DESIGN_SCREEN_LIMITS.PART_NAME);
  });

  it('counts the pockets of a large group that it does not name', () => {
    const { params } = useDesignerStore.getState();
    const cutouts = Array.from({ length: 12 }, (_, i) => ({
      ...createDefaultCutout(`c${i}`, 'circle', 5 + i, 5, 4, 4),
      groupId: 'g',
    }));
    const over = { style: 'solid', base: { ...params.base, solid: true }, cutouts } as const;
    const key = binParts({ ...params, ...over }).find(({ kind }) => kind === 'cutout')?.key ?? '';
    const selected = withPart(key, over);
    expect(selected?.pockets).toHaveLength(DESIGN_SCREEN_LIMITS.POCKET_IDS);
    expect(selected?.morePockets).toBe(4);
  });

  it('is left out with nothing selected, or a part that the design has no more', () => {
    expect(withPart(null)).toBeUndefined();
    expect(withPart('compartment:9')).toBeUndefined();
  });
});
