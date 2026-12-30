import { beforeEach, describe, expect, it } from 'vitest';
import { renderHook } from '@testing-library/react';
import { DEFAULT_BIN_PARAMS, DEFAULT_GENERATION_STATE } from '@/features/bin-designer/constants';
import { useDesignerStore } from '@/features/bin-designer/store/designer';
import { useDesignPreviewStore } from '@/features/bin-designer/store/designPreview';
import type { GenerationStatus, WasmStatus } from '@/features/bin-designer/types';
import { resetAllStores } from '@/test/testUtils';
import { useExportBlock } from '@/features/bin-designer/hooks/useExportBlock';

function blockOf(state: {
  preview?: boolean;
  wasmStatus?: WasmStatus;
  engineReady?: boolean;
  status?: GenerationStatus;
}): string | undefined {
  const { preview = false, wasmStatus = 'ready', engineReady = true, status = 'error' } = state;
  useDesignerStore.setState({
    wasmStatus,
    generation: { ...DEFAULT_GENERATION_STATE, status },
  });
  useDesignPreviewStore.setState({
    session: preview
      ? {
          id: 1,
          phase: 'open',
          error: null,
          params: DEFAULT_BIN_PARAMS,
          proposal: DEFAULT_BIN_PARAMS,
          generation: { status: 'complete', mesh: null, isDraft: false },
          splitPieceMeshes: [],
        }
      : null,
  });
  return renderHook(() => useExportBlock(false, engineReady)).result.current?.reason;
}

describe('useExportBlock', () => {
  beforeEach(() => {
    resetAllStores();
    useDesignPreviewStore.setState({ session: null });
    useDesignerStore.setState({ wasmStatus: 'unloaded', generation: DEFAULT_GENERATION_STATE });
  });

  it('gives no reason while the export is on', () => {
    expect(renderHook(() => useExportBlock(true, true)).result.current).toBeNull();
  });

  it('gives the first reason that applies', () => {
    const away = { engineReady: false };
    expect(blockOf({ ...away, preview: true, wasmStatus: 'unsupported' })).toBe('preview');
    expect(blockOf({ ...away, wasmStatus: 'unsupported' })).toBe('unsupported');
    expect(blockOf({ ...away, wasmStatus: 'error' })).toBe('failed');
    expect(blockOf({ ...away, wasmStatus: 'ready' })).toBe('stopped');
    expect(blockOf({ ...away, wasmStatus: 'loading' })).toBe('buildFailed');
    expect(blockOf({ ...away, wasmStatus: 'loading', status: 'idle' })).toBe('loading');
    expect(blockOf({ status: 'generating' })).toBe('building');
  });
});
