import { describe, it, expect, beforeEach } from 'vitest';
import { DEFAULT_BIN_PARAMS } from '../constants/defaults';
import type { GenerationStatus } from '../types';
import {
  isDesignPreviewActive,
  previewBuilding,
  useDesignPreviewStore,
  type DesignPreviewPhase,
} from './designPreview';

function show(phase: DesignPreviewPhase, status: GenerationStatus): void {
  useDesignPreviewStore.setState({
    session: {
      id: 1,
      phase,
      error: null,
      params: DEFAULT_BIN_PARAMS,
      proposal: DEFAULT_BIN_PARAMS,
      generation: { status, mesh: null, isDraft: false },
      splitPieceMeshes: [],
    },
  });
}

describe('design preview state', () => {
  beforeEach(() => useDesignPreviewStore.setState({ session: null }));

  it('is active from the moment a proposal opens until it goes', () => {
    expect(isDesignPreviewActive()).toBe(false);
    show('open', 'generating');
    expect(isDesignPreviewActive()).toBe(true);
    show('leaving', 'complete');
    expect(isDesignPreviewActive()).toBe(true);
  });

  it('counts as building only while an open proposal builds', () => {
    show('open', 'generating');
    expect(previewBuilding()).toBe(true);
    show('open', 'complete');
    expect(previewBuilding()).toBe(false);
    // After Apply the live build carries the design, not this one.
    show('applied', 'generating');
    expect(previewBuilding()).toBe(false);
  });
});
