import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { renderHook, act } from '@testing-library/react';
import { fetchDesignerShare } from './designerShare';
import { isOk, isErr } from '@/core/result';
import { DEFAULT_BIN_PARAMS } from '../constants/defaults';
import type { MeshAsset } from '@/shared/generation/meshAsset';
import { storeMeshAsset } from '@/shared/generation/meshRefs';

// Mock fetch globally
const mockFetch = vi.fn();
global.fetch = mockFetch;

vi.mock('@/shared/utils/uuid', () => ({
  generateLayoutId: () => 'test-uuid-1234',
}));

describe('fetchDesignerShare', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('fetches and returns designer params', async () => {
    mockFetch.mockResolvedValueOnce({
      ok: true,
      json: () =>
        Promise.resolve({
          layout: {
            type: 'designer',
            version: 1,
            params: DEFAULT_BIN_PARAMS,
          },
        }),
    });

    const result = await fetchDesignerShare('share-id-abc');

    expect(mockFetch).toHaveBeenCalledWith('/api/share/share-id-abc');
    expect(isOk(result)).toBe(true);
    if (isOk(result)) {
      expect(result.value).toEqual(DEFAULT_BIN_PARAMS);
    }
  });

  it('returns error for non-designer shares', async () => {
    mockFetch.mockResolvedValueOnce({
      ok: true,
      json: () =>
        Promise.resolve({
          layout: { bins: [], drawer: {} }, // layout share, not designer
        }),
    });

    const result = await fetchDesignerShare('some-id');

    expect(isErr(result)).toBe(true);
    if (isErr(result)) {
      expect(result.error.code).toBe('WRONG_TYPE');
      expect(result.error.message).toContain('not a bin design');
    }
  });

  it('returns error for corrupted designer share (no params)', async () => {
    mockFetch.mockResolvedValueOnce({
      ok: true,
      json: () =>
        Promise.resolve({
          layout: { type: 'designer', version: 1 }, // missing params
        }),
    });

    const result = await fetchDesignerShare('some-id');

    expect(isErr(result)).toBe(true);
    if (isErr(result)) {
      expect(result.error.code).toBe('INVALID_DATA');
    }
  });

  it('returns error on not found', async () => {
    mockFetch.mockResolvedValueOnce({
      ok: false,
      json: () =>
        Promise.resolve({
          error: 'Not found',
          code: 'NOT_FOUND',
        }),
    });

    const result = await fetchDesignerShare('nonexistent');

    expect(isErr(result)).toBe(true);
    if (isErr(result)) {
      expect(result.error.code).toBe('NOT_FOUND');
    }
  });

  it('returns network error on fetch failure', async () => {
    mockFetch.mockRejectedValueOnce(new Error('Timeout'));

    const result = await fetchDesignerShare('any-id');

    expect(isErr(result)).toBe(true);
    if (isErr(result)) {
      expect(result.error.code).toBe('NETWORK_ERROR');
    }
  });
});
