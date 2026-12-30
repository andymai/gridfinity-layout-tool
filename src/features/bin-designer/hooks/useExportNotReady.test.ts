import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { useToastStore } from '@/core/store/toast';
import {
  DEFAULT_BIN_PARAMS,
  DEFAULT_GENERATION_STATE,
} from '@/features/bin-designer/constants/defaults';
import { useDesignerStore } from '@/features/bin-designer/store/designer';
import { useDesignPreviewStore } from '@/features/bin-designer/store/designPreview';
import { offerPreviewAnswer, usePreviewAnswer } from '@/shared/askAi/previewAnswer';
import type { ExportNotReady } from '@/shared/components/ExportDialog';
import type { WasmStatus } from '@/shared/generation/engineIssue';
import { useExportNotReady } from './useExportNotReady';

const mocks = vi.hoisted(() => ({ engineReady: true, reloadApp: vi.fn() }));
vi.mock('@/shared/hooks/useEngineReady', () => ({ useEngineReady: () => mocks.engineReady }));
vi.mock('@/shared/pwa/staleRecovery', () => ({ reloadApp: mocks.reloadApp }));

type Blocked = Exclude<ExportNotReady, 'waiting'>;

function notReady(): ExportNotReady {
  return renderHook(() => useExportNotReady()).result.current;
}
function blocked(): Blocked {
  const reason = notReady();
  if (reason === 'waiting') throw new Error('The window only waits');
  return reason;
}
const labels = (): string[] => (blocked().actions ?? []).map(({ label }) => label);
function press(label: string): void {
  const action = blocked().actions?.find((candidate) => candidate.label === label);
  act(() => action?.onClick?.());
}

function engine(wasmStatus: WasmStatus, ready: boolean): void {
  mocks.engineReady = ready;
  useDesignerStore.setState({ wasmStatus });
}
function preview(phase: 'open' | 'applied' | 'leaving'): void {
  useDesignPreviewStore.setState({
    session: {
      id: 1,
      phase,
      error: null,
      params: DEFAULT_BIN_PARAMS,
      proposal: DEFAULT_BIN_PARAMS,
      generation: { status: 'complete', mesh: null, isDraft: false },
      splitPieceMeshes: [],
    },
  });
}

describe('useExportNotReady', () => {
  beforeEach(() => {
    mocks.reloadApp.mockClear();
    useToastStore.setState({ toasts: [] });
    useDesignerStore.setState((state) => ({
      params: { ...DEFAULT_BIN_PARAMS },
      generation: DEFAULT_GENERATION_STATE,
      history: { ...state.history, past: [], future: [] },
    }));
    engine('ready', true);
  });
  afterEach(() => {
    useDesignPreviewStore.setState({ session: null });
    usePreviewAnswer.setState({ answer: null });
  });

  it('waits while the engine loads or the bin builds', () => {
    engine('loading', false);
    expect(notReady()).toBe('waiting');
    engine('ready', true);
    expect(notReady()).toBe('waiting');
  });

  it.each([
    ['failed', 'error'],
    ['stopped', 'ready'],
  ] as const)('offers a reload when the engine %s', (_, status) => {
    engine(status, false);
    expect(labels()).toEqual(['Reload']);
    press('Reload');
    expect(mocks.reloadApp).toHaveBeenCalledExactlyOnceWith('designer_export', {
      dropWasmCache: true,
    });
  });

  it('offers nothing in a browser that cannot run the engine', () => {
    engine('unsupported', false);
    expect(labels()).toEqual([]);
  });

  describe('when the last change gives no shape', () => {
    const fail = (): void =>
      useDesignerStore.getState().setGenerationResult({
        vertices: null,
        normals: null,
        indices: null,
        edgeVertices: null,
        error: 'The cut left nothing',
        timingMs: 0,
      });

    it('takes the change back', () => {
      act(() => useDesignerStore.getState().setParams({ width: 5 }));
      act(fail);
      expect(labels()).toEqual(['Revert', 'Retry']);
      press('Revert');
      expect(useDesignerStore.getState().params.width).toBe(DEFAULT_BIN_PARAMS.width);
      expect(useToastStore.getState().toasts).toHaveLength(1);
    });

    it('only waits once the next build runs, with the failed one still on screen', () => {
      act(fail);
      act(() => useDesignerStore.getState().setGenerationStatus('generating'));
      expect(useDesignerStore.getState().generation.mesh?.error).toBeTruthy();
      expect(notReady()).toBe('waiting');
    });

    it('takes the change back after a retry that fails too', () => {
      act(() => useDesignerStore.getState().setParams({ width: 5 }));
      act(fail);
      press('Retry');
      act(fail);
      press('Revert');
      expect(useDesignerStore.getState().params.width).toBe(DEFAULT_BIN_PARAMS.width);
    });

    it('tries again, and has nothing to take back in a new bin', () => {
      fail();
      expect(labels()).toEqual(['Retry']);
      const before = useDesignerStore.getState().generation.epoch;
      press('Retry');
      expect(useDesignerStore.getState().generation.epoch).toBeGreaterThan(before);
      expect(useDesignerStore.getState().history.past).toEqual([]);
    });
  });

  describe('during a preview from Ask AI', () => {
    it('gives the answers of its card', () => {
      const apply = vi.fn();
      const discard = vi.fn();
      offerPreviewAnswer({ applyLabel: 'Apply', apply, discard, focusChat: null });
      preview('open');
      expect(labels()).toEqual(['Apply', "Don't apply"]);
      press('Apply');
      expect(apply).toHaveBeenCalledOnce();
      press("Don't apply");
      expect(discard).toHaveBeenCalledOnce();
    });

    it('names the preview alone when no card can answer', () => {
      preview('open');
      expect(blocked().message).toBe("This change isn't applied yet. Apply it to export it.");
      expect(labels()).toEqual([]);
    });

    it.each(['applied', 'leaving'] as const)('waits for the build once it is %s', (phase) => {
      preview(phase);
      expect(notReady()).toBe('waiting');
    });
  });
});
