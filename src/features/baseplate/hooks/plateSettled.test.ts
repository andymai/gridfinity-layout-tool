import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_BASEPLATE_PARAMS } from '@/core/baseplateDefaults';
import { useBaseplatePageStore } from '../store/baseplatePageStore';
import { waitForPlateCapture, waitForPlateSettled } from './plateSettled';

beforeEach(() => {
  vi.useFakeTimers();
  useBaseplatePageStore.getState().setPreviewParams(null);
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
});

describe('waitForPlateCapture after a preview', () => {
  it('captures once the live plate builds', async () => {
    useBaseplatePageStore
      .getState()
      .setPreviewParams({ ...DEFAULT_BASEPLATE_PARAMS, magnetHoles: true });
    let result: boolean | null = null;
    void waitForPlateCapture(() => false).then((ok) => {
      result = ok;
    });
    await vi.advanceTimersByTimeAsync(1_000);
    useBaseplatePageStore.getState().setPreviewParams(null);
    useBaseplatePageStore.getState().setGenerationStatus('generating');
    await vi.advanceTimersByTimeAsync(1_000);
    useBaseplatePageStore.getState().setGenerationStatus('complete');
    await vi.advanceTimersByTimeAsync(1_000);
    expect(result).toBe(true);
  });

  it('captures nothing when the live build fails, since the scene can still show the preview', async () => {
    useBaseplatePageStore
      .getState()
      .setPreviewParams({ ...DEFAULT_BASEPLATE_PARAMS, magnetHoles: true });
    let result: boolean | null = null;
    void waitForPlateCapture(() => false).then((ok) => {
      result = ok;
    });
    await vi.advanceTimersByTimeAsync(1_000);
    useBaseplatePageStore.getState().setPreviewParams(null);
    useBaseplatePageStore.getState().setGenerationStatus('generating');
    await vi.advanceTimersByTimeAsync(1_000);
    useBaseplatePageStore.getState().setGenerationStatus('error');
    await vi.advanceTimersByTimeAsync(1_000);
    expect(result).toBe(false);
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
