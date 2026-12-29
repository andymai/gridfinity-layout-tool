import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { useDesignerStore } from '@/features/bin-designer/store/designer';
import { useDesignPreviewStore } from '@/features/bin-designer/store/designPreview';
import { DEFAULT_BIN_PARAMS } from '@/features/bin-designer/constants';
import type { GenerationStatus } from '@/features/bin-designer/types';
import {
  acquireBridgeLease,
  liveBuilding,
  markLiveSplitBuild,
  _resetBridgeLease,
  type BridgeLease,
} from './bridgeLease';

function setLiveStatus(status: GenerationStatus): void {
  const state = useDesignerStore.getState();
  useDesignerStore.setState({ generation: { ...state.generation, status } });
}

function setPreviewStatus(status: GenerationStatus | null): void {
  useDesignPreviewStore.setState({
    session:
      status === null
        ? null
        : {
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

async function settled<T>(promise: Promise<T>): Promise<{ done: boolean; value?: T }> {
  let state: { done: boolean; value?: T } = { done: false };
  void promise.then((value) => {
    state = { done: true, value };
  });
  for (let i = 0; i < 5; i++) await Promise.resolve();
  return state;
}

describe('bridge lease', () => {
  beforeEach(() => {
    _resetBridgeLease();
    setLiveStatus('complete');
    setPreviewStatus(null);
  });
  afterEach(() => _resetBridgeLease());

  it('grants at once while the live design is idle and nobody holds the bridge', async () => {
    const lease = await acquireBridgeLease('preview');
    expect(lease).not.toBeNull();
    lease?.release();
  });

  it('waits while the live design builds, then grants', async () => {
    setLiveStatus('generating');
    const pending = acquireBridgeLease('preview');
    expect((await settled(pending)).done).toBe(false);

    setLiveStatus('complete');
    const lease = await pending;
    expect(lease).not.toBeNull();
    lease?.release();
  });

  it('gives a preview the bridge of a 3D model, but not the bridge of a picture', async () => {
    const model = await acquireBridgeLease('model');
    const preview = await acquireBridgeLease('preview');
    expect(model?.held()).toBe(false);
    model?.release();
    const picture = acquireBridgeLease('background');
    expect((await settled(picture)).done).toBe(false);
    preview?.release();
    await picture;
    expect((await settled(acquireBridgeLease('preview'))).done).toBe(false);
  });

  it('holds while the live design cuts its split pieces', async () => {
    const done = markLiveSplitBuild();
    expect(liveBuilding()).toBe(true);
    const pending = acquireBridgeLease('preview');
    expect((await settled(pending)).done).toBe(false);

    done();
    expect(liveBuilding()).toBe(false);
    (await pending)?.release();
  });

  it('lets a background render past a live split, which runs in its own slot', async () => {
    const done = markLiveSplitBuild();
    const background = await acquireBridgeLease('background', undefined, 50);
    expect(background).not.toBeNull();
    background?.release();
    done();
  });

  it('gives the bridge to one holder at a time', async () => {
    const first = await acquireBridgeLease('background');
    const second = acquireBridgeLease('background');
    expect((await settled(second)).done).toBe(false);

    first?.release();
    const lease = await second;
    expect(lease).not.toBeNull();
    lease?.release();
  });

  it('serves a waiting preview before a waiting background render', async () => {
    const held = await acquireBridgeLease('background');
    const order: string[] = [];
    const background = acquireBridgeLease('background').then((lease) => {
      order.push('background');
      return lease;
    });
    const preview = acquireBridgeLease('preview').then((lease) => {
      order.push('preview');
      return lease;
    });

    held?.release();
    const previewLease = await preview;
    expect(order).toEqual(['preview']);
    previewLease?.release();
    (await background)?.release();
    expect(order).toEqual(['preview', 'background']);
  });

  it('keeps a background render waiting while a preview builds between its turns', async () => {
    setPreviewStatus('generating');
    const background = acquireBridgeLease('background');
    expect((await settled(background)).done).toBe(false);

    setPreviewStatus('complete');
    (await background)?.release();
  });

  it('lets one release free the bridge only once', async () => {
    const first = (await acquireBridgeLease('preview')) as BridgeLease;
    first.release();
    const second = await acquireBridgeLease('preview');
    first.release();
    const third = acquireBridgeLease('preview');
    expect((await settled(third)).done, 'a stale release must not free a new holder').toBe(false);
    second?.release();
    (await third)?.release();
  });

  it('resolves null when its caller aborts or its bound passes', async () => {
    setLiveStatus('generating');
    const controller = new AbortController();
    const aborted = acquireBridgeLease('preview', controller.signal);
    controller.abort();
    await expect(aborted).resolves.toBeNull();

    await expect(acquireBridgeLease('background', undefined, 5)).resolves.toBeNull();

    // Neither left a waiter behind to take the bridge later.
    setLiveStatus('complete');
    const lease = await acquireBridgeLease('preview');
    expect(lease).not.toBeNull();
    lease?.release();
  });
});
