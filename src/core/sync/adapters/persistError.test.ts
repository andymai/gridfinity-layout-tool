import { describe, expect, it } from 'vitest';
import { err, ok, storageCorrupted, storageNotFound, storageUnavailable } from '@/core/result';
import { readableOrNull, syncPersistError } from './persistError';

describe('syncPersistError', () => {
  it('names the failure code in the message', () => {
    const error = syncPersistError('saveDesign', 'baseplate_1', storageUnavailable('indexedDB'));
    expect(error.message).toBe('saveDesign failed for baseplate_1: STORAGE_UNAVAILABLE');
  });

  it('attaches the StorageError as cause so the original DOMException survives', () => {
    const domException = new DOMException('quota', 'QuotaExceededError');
    const storageError = storageUnavailable('indexedDB', domException);
    const error = syncPersistError('saveDesign', 'design_9', storageError);
    expect(error.cause).toBe(storageError);
    expect((error.cause as { cause?: unknown }).cause).toBe(domException);
  });
});

describe('readableOrNull', () => {
  it('gives the row, and null for one that is gone or cannot be used', () => {
    expect(readableOrNull('loadDesign', 'd1', ok('row'))).toBe('row');
    expect(readableOrNull('loadDesign', 'd1', err(storageNotFound('d1')))).toBeNull();
    expect(readableOrNull('loadDesign', 'd1', err(storageCorrupted('d1', ['params'])))).toBeNull();
  });

  it('throws when the storage gives no answer, because the row can still be there', () => {
    expect(() => readableOrNull('loadDesign', 'd1', err(storageUnavailable('indexedDB')))).toThrow(
      'loadDesign failed for d1: STORAGE_UNAVAILABLE'
    );
  });
});
