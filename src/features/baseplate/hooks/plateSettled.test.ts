import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_BASEPLATE_PARAMS } from '@/core/baseplateDefaults';
import { useBaseplatePageStore } from '../store/baseplatePageStore';
import { waitForPlateSettled } from './plateSettled';

beforeEach(() => {
  vi.useFakeTimers();
  useBaseplatePageStore.getState().setPreviewParams(null);
  useBaseplatePageStore.getState().setGenerationStatus('complete');
});
afterEach(() => vi.useRealTimers());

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
