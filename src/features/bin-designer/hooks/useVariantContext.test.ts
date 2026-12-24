import { act, renderHook, waitFor } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import { ok } from '@/core/result';
import { designId } from '@/core/types';
import { DEFAULT_BIN_PARAMS } from '@/features/bin-designer/constants';
import type * as Storage from '@/features/bin-designer/storage/DesignerStorage';
import { useDesignerStore } from '@/features/bin-designer/store';
import type { SavedDesign } from '@/features/bin-designer/types';
import { resetAllStores } from '@/test/testUtils';
import { useVariantContext } from './useVariantContext';

const saved = vi.hoisted(() => new Map<string, unknown>());
vi.mock('@/features/bin-designer/storage/DesignerStorage', async (original) => ({
  ...(await original<typeof Storage>()),
  loadDesign: (id: string) => Promise.resolve(ok(saved.get(id))),
}));

const design = (id: string, more: Partial<SavedDesign> = {}): SavedDesign => ({
  id: designId(id),
  name: id,
  params: DEFAULT_BIN_PARAMS,
  thumbnail: null,
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
  exportFileNameConfig: null,
  ...more,
});

beforeEach(() => {
  resetAllStores();
  useDesignerStore.setState(useDesignerStore.getInitialState());
  saved.clear();
  saved.set('parent', design('parent'));
  saved.set('own', design('own', { variantOf: designId('parent') }));
});

it('is not sure of a design until it has read it', async () => {
  const { result } = renderHook(() => useVariantContext('own'));
  expect(result.current.isLoading).toBe(true);
  await waitFor(() => expect(result.current.isLoading).toBe(false));
  expect(result.current).toMatchObject({ isVariant: true, parentName: 'parent' });
});

it('notices in every place that uses it that the open design was detached', async () => {
  const { result } = renderHook(() => useVariantContext('own'));
  await waitFor(() => expect(result.current.isVariant).toBe(true));
  const detached = design('own');
  saved.set('own', detached);
  act(() => useDesignerStore.getState().loadDesign(detached));
  await waitFor(() => expect(result.current.isVariant).toBe(false));
});
