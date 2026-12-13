import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_BASEPLATE_PARAMS } from '@/core/baseplateDefaults';
import { useBaseplatePageStore } from '../store/baseplatePageStore';
import { EMPTY_MESH } from './generationMeshEntries';
import { waitForPlateCapture, waitForPlateSettled } from './plateSettled';

beforeEach(() => {
  vi.useFakeTimers();
  useBaseplatePageStore.setState({ meshSource: null, buildSource: 'live' });
  useBaseplatePageStore.getState().clearPreview();
  useBaseplatePageStore.getState().setGenerationStatus('complete');
});
afterEach(() => vi.useRealTimers());

describe('waitForPlateCapture', () => {
  it('waits again when a preview starts during the frame delay', async () => {
    let ready = false;
    void waitForPlateCapture(() => false).then(() => {
      ready = true;
    });
    await vi.advanceTimersByTimeAsync(10);
    useBaseplatePageStore
      .getState()
      .setPreviewParams({ ...DEFAULT_BASEPLATE_PARAMS, magnetHoles: true });
    await vi.advanceTimersByTimeAsync(5_000);
    expect(ready).toBe(false);
    useBaseplatePageStore.getState().setPreviewParams(null);
    await vi.advanceTimersByTimeAsync(1_000);
    expect(ready).toBe(true);
  });

  it('waits while a grid shift alone shows as a preview', async () => {
    let ready = false;
    useBaseplatePageStore.getState().setPreview(null, { x: 3, y: 0 });
    void waitForPlateCapture(() => false).then(() => {
      ready = true;
    });
    await vi.advanceTimersByTimeAsync(10_000);
    expect(ready).toBe(false);
    useBaseplatePageStore.getState().clearPreview();
    await vi.advanceTimersByTimeAsync(1_000);
    expect(ready).toBe(true);
  });
});

describe('waitForPlateCapture after a preview', () => {
  const PREVIEW = { ...DEFAULT_BASEPLATE_PARAMS, magnetHoles: true };
  const mesh = { ...EMPTY_MESH, vertices: new Float32Array(9) };

  // A preview builds its mesh, then ends, and the live build starts.
  const previewThenLive = (): void => {
    const page = useBaseplatePageStore.getState();
    page.setPreviewParams(PREVIEW);
    page.setGenerationStatus('generating');
    page.setGenerationResult(mesh);
    page.setGenerationStatus('complete');
    page.setPreviewParams(null);
    page.setGenerationStatus('generating');
  };

  const capture = async (): Promise<boolean | null> => {
    let result: boolean | null = null;
    void waitForPlateCapture(() => false).then((ok) => {
      result = ok;
    });
    await vi.advanceTimersByTimeAsync(2_000);
    return result;
  };

  it('captures once the live plate builds its own mesh', async () => {
    previewThenLive();
    useBaseplatePageStore.getState().setGenerationResult(mesh);
    useBaseplatePageStore.getState().setGenerationStatus('complete');
    expect(await capture()).toBe(true);
  });

  it("captures nothing when the live build fails and the preview's mesh stays on screen", async () => {
    previewThenLive();
    // A failed exact build keeps the last mesh and reports complete.
    useBaseplatePageStore.getState().setGenerationStatus('complete');
    expect(await capture()).toBe(false);
  });
});

describe('waitForPlateCapture with a stuck worker', () => {
  it('still captures once the wait times out, as before, with no preview showing', async () => {
    useBaseplatePageStore.getState().setGenerationStatus('generating');
    let ready = false;
    void waitForPlateCapture(() => false).then(() => {
      ready = true;
    });
    await vi.advanceTimersByTimeAsync(4_000);
    expect(ready).toBe(false);
    await vi.advanceTimersByTimeAsync(2_000);
    expect(ready).toBe(true);
  });
});

describe('waitForPlateSettled', () => {
  it('waits while a preview shows, however long, then for the live plate to settle', async () => {
    useBaseplatePageStore
      .getState()
      .setPreviewParams({ ...DEFAULT_BASEPLATE_PARAMS, magnetHoles: true });
    let settled = false;
    void waitForPlateSettled(() => false).then(() => {
      settled = true;
    });
    await vi.advanceTimersByTimeAsync(60_000);
    expect(settled).toBe(false);
    useBaseplatePageStore.getState().setPreviewParams(null);
    useBaseplatePageStore.getState().setGenerationStatus('generating');
    await vi.advanceTimersByTimeAsync(1000);
    expect(settled).toBe(false);
    useBaseplatePageStore.getState().setGenerationStatus('complete');
    await vi.advanceTimersByTimeAsync(1000);
    expect(settled).toBe(true);
  });
});
