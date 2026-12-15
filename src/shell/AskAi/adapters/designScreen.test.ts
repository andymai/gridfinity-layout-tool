import { describe, expect, it } from 'vitest';
import { useDesignerStore } from '@/features/bin-designer/store';
import type { DesignerState } from '@/features/bin-designer/types/designerState';
import type { GenerationResult } from '@/features/bin-designer/types/generation';
import { designScreen, DESIGN_SCREEN_LIMITS } from '@/agent/contract/designScreen';
import { designScreenOf } from './designScreen';

type ScreenState = Pick<DesignerState, 'params' | 'generation' | 'wasmStatus'>;

const NOZZLE = 0.4;

const built = (mesh: Partial<GenerationResult>, over: Partial<ScreenState> = {}): ScreenState => {
  const live = useDesignerStore.getState();
  return {
    params: live.params,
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

  it('marks a failure of an engine that did not load, which no setting causes', () => {
    expect(designScreenOf(failed('WASM failed', 'unsupported'), NOZZLE).failure?.engine).toBe(true);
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
      { code: 'captionDropped', scope: 'compartment', index: 0, tooShort: true, fitsAtDepthMm: 16 },
      {
        code: 'captionDropped',
        scope: 'compartment',
        index: 2,
        tooShort: false,
        fitsAtDepthMm: null,
      },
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

  it('names a greyed-out feature that the settings turn on, with the reason the panel gives', () => {
    const { params } = useDesignerStore.getState();
    const screen = designScreenOf(
      built(
        {},
        { params: { ...params, base: { ...params.base, style: 'flat', halfSockets: true } } }
      ),
      NOZZLE
    );
    const half = screen.locked.find((f) => f.feature === 'base.halfSockets');
    expect(half).toMatchObject({ enabled: true, blockedBy: ['base.flat'] });
    expect(half?.reason).not.toBe('');
    expect(half?.reason).not.toContain('binDesigner.');
    expect(screen.locked[0]?.enabled).toBe(true);
  });
});
