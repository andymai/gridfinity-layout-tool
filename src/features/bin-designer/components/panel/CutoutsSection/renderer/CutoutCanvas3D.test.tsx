import { describe, it, expect, vi, afterEach } from 'vitest';
import { act, render, waitFor } from '@testing-library/react';
import type * as Fiber from '@react-three/fiber';
import { standInRenderer } from '@/test/mountScene';
import { CutoutCanvas3D, type CutoutCanvas3DProps } from './CutoutCanvas3D';

const { draw } = vi.hoisted(() => ({ draw: vi.fn() }));
vi.mock('@react-three/fiber', async (importOriginal) => {
  const fiber = await importOriginal<typeof Fiber>();
  return {
    ...fiber,
    Canvas: (props: Fiber.CanvasProps) => (
      <fiber.Canvas
        {...props}
        gl={({ canvas }) => standInRenderer(canvas as HTMLCanvasElement, draw)}
      />
    ),
  };
});

const emptyBoard: CutoutCanvas3DProps = {
  cutouts: [],
  binWidth: 80,
  binDepth: 60,
  canvasWidth: 400,
  canvasHeight: 300,
  selection: new Set(),
  preview: new Map(),
  mode: { type: 'idle' },
  drawingPreview: null,
  pathDrawingPreview: null,
  activeGuides: [],
  marquee: null,
  onBackgroundPointerDown: vi.fn(),
  onPointerMove: vi.fn(),
  onPointerUp: vi.fn(),
  onSelectCutout: vi.fn(),
  onDoubleClickCutout: vi.fn(),
  onResizeStart: vi.fn(),
  onRotateStart: vi.fn(),
  onGroupRotateStart: vi.fn(),
  onGroupScaleStart: vi.fn(),
};

/** Waits until the board draws nothing more, then forgets the frames so far. */
async function settle(): Promise<void> {
  await waitFor(() => expect(draw).toHaveBeenCalled());
  await waitFor(async () => {
    draw.mockClear();
    await act(async () => new Promise((resolve) => setTimeout(resolve, 100)));
    expect(draw).not.toHaveBeenCalled();
  });
}

describe('CutoutCanvas3D', () => {
  afterEach(() => vi.restoreAllMocks());

  it('exports a function', () => {
    expect(typeof CutoutCanvas3D).toBe('function');
  });

  it('draws the board again when the browser gives a lost WebGL context back', async () => {
    // jsdom has no layout, and R3F mounts the scene only in a canvas that has a size.
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue(
      new DOMRect(0, 0, 400, 300)
    );
    const { container } = render(<CutoutCanvas3D {...emptyBoard} />);
    await settle();

    const canvas = container.querySelector('canvas');
    act(() => {
      canvas?.dispatchEvent(new Event('webglcontextlost'));
      canvas?.dispatchEvent(new Event('webglcontextrestored'));
    });

    await waitFor(() => expect(draw).toHaveBeenCalled());
  });
});
