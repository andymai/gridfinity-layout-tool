import { describe, it, expect, beforeEach } from 'vitest';
import { useDesignerStore } from '@/features/bin-designer/store/designer';
import { useDesignPreviewStore } from '@/features/bin-designer/store/designPreview';
import { DEFAULT_BIN_PARAMS } from '@/features/bin-designer/constants';
import { editorBuilding, untilEditorIdle } from './editorIdle';

function setStatus(status: 'idle' | 'generating'): void {
  const state = useDesignerStore.getState();
  useDesignerStore.setState({ generation: { ...state.generation, status } });
}

describe('untilEditorIdle', () => {
  beforeEach(() => setStatus('idle'));

  it('resolves at once while the editor is idle', async () => {
    expect(editorBuilding()).toBe(false);
    await expect(untilEditorIdle()).resolves.toBe(true);
  });

  it('waits for a build to end', async () => {
    setStatus('generating');
    let done = false;
    const waiting = untilEditorIdle().then(() => {
      done = true;
    });
    await Promise.resolve();
    expect(done).toBe(false);
    setStatus('idle');
    await waiting;
    expect(done).toBe(true);
  });

  it('reports false when its bound passes or its caller aborts first', async () => {
    setStatus('generating');
    await expect(untilEditorIdle(undefined, 5)).resolves.toBe(false);
    const controller = new AbortController();
    const waiting = untilEditorIdle(controller.signal);
    controller.abort();
    await expect(waiting).resolves.toBe(false);
  });
});

describe('editorBuilding with a design preview', () => {
  beforeEach(() => {
    setStatus('idle');
    useDesignPreviewStore.setState({ session: null });
  });

  function setPreview(status: 'generating' | 'complete'): void {
    useDesignPreviewStore.setState({
      session: {
        id: 1,
        phase: 'open',
        error: null,
        params: DEFAULT_BIN_PARAMS,
        proposal: DEFAULT_BIN_PARAMS,
        generation: { status, mesh: null, isDraft: false },
        splitPieceMeshes: [],
      },
    });
  }

  it('counts a preview that is still building', () => {
    setPreview('generating');
    expect(editorBuilding()).toBe(true);
    setPreview('complete');
    expect(editorBuilding()).toBe(false);
  });

  it('waits for the preview build to end', async () => {
    setPreview('generating');
    let done = false;
    const waiting = untilEditorIdle().then(() => {
      done = true;
    });
    await Promise.resolve();
    expect(done).toBe(false);
    setPreview('complete');
    await waiting;
    expect(done).toBe(true);
  });
});
