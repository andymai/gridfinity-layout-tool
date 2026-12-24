import { afterEach, describe, expect, it, vi } from 'vitest';
import { render } from '@testing-library/react';
import { OrthographicCamera, PerspectiveCamera } from 'three';
import type { Camera } from 'three';
import { PreviewContextSync } from '@/features/bin-designer/components/PreviewCanvas/PreviewContextSync';
import { setPreviewContext, setPreviewViewCamera } from '@/features/bin-designer/utils/thumbnail';

let camera: Camera;
const gl = {};
const scene = {};
const invalidate = vi.fn();

vi.mock('@react-three/fiber', () => ({ useThree: () => ({ gl, scene, camera, invalidate }) }));
vi.mock('@/features/bin-designer/utils/thumbnail', () => ({
  setPreviewContext: vi.fn(),
  setPreviewViewCamera: vi.fn(),
}));

describe('PreviewContextSync', () => {
  afterEach(() => vi.clearAllMocks());

  it('gives the thumbnails the perspective camera', () => {
    camera = new PerspectiveCamera();
    render(<PreviewContextSync />);
    expect(setPreviewContext).toHaveBeenCalledWith(gl, scene, camera, invalidate);
    expect(setPreviewViewCamera).toHaveBeenCalledWith(camera);
  });

  it('keeps the last perspective camera while the view is orthographic', () => {
    camera = new OrthographicCamera();
    render(<PreviewContextSync />);
    expect(setPreviewContext).not.toHaveBeenCalled();
    expect(setPreviewViewCamera).toHaveBeenCalledWith(camera);
  });
});
