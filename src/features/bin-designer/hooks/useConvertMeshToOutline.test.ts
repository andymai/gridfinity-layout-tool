// @vitest-environment jsdom
import { describe, it, expect, beforeEach } from 'vitest';
import { renderHook } from '@testing-library/react';
import { useToastStore, INITIAL_TOAST_STATE } from '@/core/store/toast';
import { useDesignerStore } from '@/features/bin-designer/store';
import type { Cutout } from '@/features/bin-designer/types';
import type { MeshAsset, MeshAssetRef } from '@/shared/generation/meshAsset';
import { useConvertMeshToOutline } from './useConvertMeshToOutline';

const square = [
  { x: 0, y: 0 },
  { x: 20, y: 0 },
  { x: 20, y: 10 },
  { x: 0, y: 10 },
];

const asset: MeshAsset = {
  name: 'wrench',
  data: 'AAAA',
  triangleCount: 12,
  sizeMm: { x: 20, y: 10, z: 5 },
  outlines: [square],
};

const mesh: Cutout = {
  id: 'mesh-1',
  shape: 'mesh',
  meshId: 'asset-1',
  x: 30,
  y: 30,
  width: 20,
  depth: 10,
  cutDepth: 5,
  rotation: 0,
  cornerRadius: 0,
  label: '',
  groupId: null,
};

function withAsset(entry: MeshAsset | MeshAssetRef) {
  useDesignerStore.setState((s) => ({
    params: { ...s.params, cutouts: [mesh], meshAssets: { 'asset-1': entry } },
  }));
}

const toasts = () => useToastStore.getState().toasts.map((t) => [t.type, t.message]);

describe('useConvertMeshToOutline', () => {
  beforeEach(() => {
    useDesignerStore.setState(useDesignerStore.getInitialState());
    useToastStore.setState(INITIAL_TOAST_STATE);
  });

  it('converts without a toast', async () => {
    withAsset(asset);
    await renderHook(() => useConvertMeshToOutline()).result.current('mesh-1');
    expect(useDesignerStore.getState().params.cutouts[0].shape).toBe('path');
    expect(toasts()).toEqual([]);
  });

  it('says why a model in two parts has no outline, and changes nothing', async () => {
    withAsset({ ...asset, outlines: [square, square.map(({ x, y }) => ({ x: x + 40, y }))] });
    await renderHook(() => useConvertMeshToOutline()).result.current('mesh-1');
    expect(useDesignerStore.getState().params.cutouts[0].shape).toBe('mesh');
    expect(toasts()).toEqual([['info', expect.stringMatching(/more than one part/)]]);
  });

  it('changes nothing when another design opens while the converter loads', async () => {
    withAsset(asset);
    const run = renderHook(() => useConvertMeshToOutline()).result.current('mesh-1');
    useDesignerStore.setState((s) => ({ designSession: s.designSession + 1 }));
    await run;
    expect(useDesignerStore.getState().params.cutouts[0].shape).toBe('mesh');
    expect(toasts()).toEqual([]);
  });

  it('says the model is still loading', async () => {
    withAsset({ name: 'wrench', hash: 'abc', triangleCount: 12, sizeMm: asset.sizeMm, bytes: 600 });
    await renderHook(() => useConvertMeshToOutline()).result.current('mesh-1');
    expect(toasts()).toEqual([['info', expect.stringMatching(/still loading/)]]);
  });
});
