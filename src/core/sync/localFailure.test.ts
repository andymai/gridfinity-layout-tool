// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { storageQuotaExceeded, storageUnavailable } from '@/core/result';
import type { StorageError } from '@/core/result';
import { syncPersistError } from './adapters/persistError';
import { reportLocalFailure } from './localFailure';
import { useSyncStatusStore } from './status';

const ID = 'bp-3f1c2a7e';
const persistError = (error: StorageError) => syncPersistError('saveDesign', ID, error);

beforeEach(() => {
  useSyncStatusStore.getState().reset();
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('reportLocalFailure', () => {
  it.each([
    ['an exception', false, new TypeError("Cannot read properties of undefined (reading 'some')")],
    ['storage that is not available', false, persistError(storageUnavailable('indexedDB'))],
    ['a full disk', true, persistError(storageQuotaExceeded())],
    [
      'a full disk that the store calls unavailable',
      true,
      persistError(storageUnavailable('indexedDB', new DOMException('', 'QuotaExceededError'))),
    ],
  ])('logs the details of %s, and keeps them out of the status', (_name, isDeviceFull, error) => {
    reportLocalFailure({ kind: 'baseplates', id: ID, error });

    expect(useSyncStatusStore.getState()).toMatchObject({ state: 'error' });
    expect(useSyncStatusStore.getState().lastError).toEqual({ kind: 'baseplates', isDeviceFull });
    expect(console.warn).toHaveBeenCalledExactlyOnceWith(expect.any(String), {
      kind: 'baseplates',
      id: ID,
      error: String(error),
    });
  });
});
