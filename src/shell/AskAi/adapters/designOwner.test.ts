import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useHistoryStore } from '@/core/cqrs/undo/historyStore';
import { useDesignerStore } from '@/features/bin-designer';
import { DEFAULT_BIN_PARAMS } from '@/features/bin-designer/constants/defaults';
import { useDesignPreviewStore } from '@/features/bin-designer/store/designPreview';
import type {
  DesignPreviewPhase,
  DesignPreviewSession,
} from '@/features/bin-designer/store/designPreview';
import type { GenerationStatus } from '@/features/bin-designer/types';
import { resetAllStores } from '@/test/testUtils';
import { stepFrom, undos } from '@/shell/AskAi/adapters/designCallShared';
import { designOwner } from './designOwner';

const preview = (
  phase: DesignPreviewPhase,
  status: GenerationStatus,
  error: string | null = null
): DesignPreviewSession => ({
  id: 1,
  phase,
  proposal: DEFAULT_BIN_PARAMS,
  params: DEFAULT_BIN_PARAMS,
  generation: { status, mesh: null, isDraft: false },
  splitPieceMeshes: [],
  error,
});

beforeEach(() => {
  resetAllStores();
  undos.clear();
  useDesignPreviewStore.setState({ session: null });
});

describe('designOwner', () => {
  it('owns design changes as soon as the change code loads', async () => {
    vi.resetModules();
    const { changeOwnerOf } = await import('@/features/ask-ai/adapter');
    expect(changeOwnerOf('design')).toBeUndefined();
    const changes = await import('./designerChanges');
    expect(changeOwnerOf('design')).toBeDefined();
    expect(changeOwnerOf('design')).toBe(changes.designOwner);
  });

  it.each([
    ['idle', 'building'],
    ['generating', 'building'],
    ['complete', 'built'],
    ['error', 'failed'],
  ] as const)('reads a preview that is %s as %s', (status, build) => {
    useDesignPreviewStore.setState({ session: preview('open', status) });
    expect(designOwner.build()).toBe(build);
  });

  it('gives the build and its error only while the preview waits for the reader', () => {
    expect(designOwner.build()).toBeNull();
    expect(designOwner.buildError()).toBeNull();
    useDesignPreviewStore.setState({ session: preview('open', 'error', 'No room') });
    expect(designOwner.buildError()).toBe('No room');
    for (const phase of ['applied', 'leaving'] as const) {
      useDesignPreviewStore.setState({ session: preview(phase, 'error', 'No room') });
      expect(designOwner.build(), phase).toBeNull();
      expect(designOwner.buildError(), phase).toBeNull();
    }
  });

  it('follows the design, both histories and the preview until it stops', () => {
    const listener = vi.fn();
    const stop = designOwner.subscribe(listener);
    const moves = [
      () => useDesignerStore.setState({ designName: 'Other' }),
      () => useHistoryStore.setState({ past: [] }),
      () => useDesignPreviewStore.setState({ session: preview('open', 'generating') }),
    ];
    moves.forEach((move, index) => {
      move();
      expect(listener).toHaveBeenCalledTimes(index + 1);
    });
    stop();
    for (const move of moves) move();
    expect(listener).toHaveBeenCalledTimes(moves.length);
  });

  it('undoes nothing for a call that applied no change', () => {
    expect(designOwner.canUndo('unknown')).toBe(false);
    expect(designOwner.undo('unknown')).toBe(false);
    expect(designOwner.undone?.('unknown')).toBeNull();
  });

  it('knows whether a change is taken back only while the designer history holds its step', () => {
    const { setParams, undo, redo, newDesign } = useDesignerStore.getState();
    const before = useDesignerStore.getState().params;
    setParams({ height: 9 });
    undos.set('toolu_h', { designId: null, step: stepFrom(before), layoutStep: null });
    expect(designOwner.undone?.('toolu_h')).toBe(false);
    undo();
    expect(designOwner.undone?.('toolu_h')).toBe(true);
    redo();
    expect(designOwner.canUndo('toolu_h')).toBe(true);
    setParams({ width: 3 });
    expect(designOwner.undone?.('toolu_h')).toBe(false);
    newDesign();
    expect(designOwner.undone?.('toolu_h')).toBeNull();
  });

  it('offers no Undo of a change that a new edit dropped after its Undo', () => {
    const { setParams, undo } = useDesignerStore.getState();
    const before = useDesignerStore.getState().params;
    setParams({ height: 9 });
    undos.set('toolu_h', { designId: null, step: stepFrom(before), layoutStep: null });
    undo();
    setParams({ width: 3 });
    expect(designOwner.undone?.('toolu_h')).toBeNull();
    expect(designOwner.canUndo('toolu_h')).toBe(false);
  });
});
