import { beforeEach, describe, it, expect, vi } from 'vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { createRef } from 'react';
import type { Box3 } from 'three';
import { Group, OrthographicCamera, Vector3 } from 'three';
import { useDesignerStore } from '@/features/bin-designer/store/designer';
import { InvalidateBridge, ScenePickBridge, FrameSelectionBridge } from './WorkshopSceneBridges';
import type { MarqueeRect } from './WorkshopSceneBridges';
import type { PlacedPart } from './workshopPlacement';

const invalidate = vi.fn();
// Top-down ortho camera over a 100x100 canvas whose frustum spans scene
// [-50, 50] on both axes, so scene (x, y) lands at pixel (x + 50, 50 - y).
const camera = new OrthographicCamera(-50, 50, 50, -50, 0.1, 1000);
camera.position.set(0, 0, 100);
camera.lookAt(0, 0, 0);
camera.updateMatrixWorld();
camera.updateProjectionMatrix();
vi.mock('@react-three/fiber', () => ({
  useThree: (selector?: (s: unknown) => unknown) => {
    const state = { camera, size: { width: 100, height: 100 }, invalidate };
    return selector ? selector(state) : state;
  },
}));
vi.mock('./workshopPlacement', () => ({ storeToScene: (v: number) => v }));

vi.mock('@/shared/types/assemblyPlacement', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  partFootprint: () => ({ w: 4, d: 4 }),
}));

const PIN = {};
const placed = (selectId: string, x: number, y: number): PlacedPart =>
  ({ selectId, x, y, z: 0, topZ: 0, node: PIN }) as unknown as PlacedPart;

describe('InvalidateBridge', () => {
  it('lends the canvas invalidate to the ref while mounted', () => {
    const ref = createRef<(() => void) | null>();
    const { unmount } = render(<InvalidateBridge invalidateRef={ref} />);
    expect(ref.current).toBe(invalidate);
    unmount();
    expect(ref.current).toBeNull();
  });
});

describe('ScenePickBridge', () => {
  it('picks the parts whose projected centers fall inside the marquee', () => {
    const pickRef = createRef<((rect: MarqueeRect) => string[]) | null>();
    render(
      <ScenePickBridge
        pickRef={pickRef}
        placements={[placed('near', -25, 25), placed('far', 25, -25)]}
        flatFrameRef={createRef()}
        baseW={100}
        baseD={100}
      />
    );
    expect(pickRef.current?.({ minX: 0, minY: 0, maxX: 50, maxY: 50 })).toEqual(['near']);
    expect(pickRef.current?.({ minX: 0, minY: 0, maxX: 100, maxY: 100 })).toEqual(['near', 'far']);
  });
});

describe('FrameSelectionBridge', () => {
  const part = (selectId: string, x: number, topZ = 30): PlacedPart => ({
    ...placed(selectId, x, 0),
    topZ,
  });
  const zoomToFit = vi.fn<(shown?: Box3) => void>();

  function renderFrame(placements: PlacedPart[], tilt = 0) {
    const flat = new Group();
    flat.position.z = tilt;
    flat.updateMatrixWorld();
    const frameRef = createRef<(() => void) | null>();
    zoomToFit.mockClear();
    render(
      <FrameSelectionBridge
        frameRef={frameRef}
        zoomToFit={zoomToFit}
        placements={placements}
        flatFrameRef={{ current: flat }}
        baseW={60}
        baseD={80}
      />
    );
    return () => {
      const [box] = zoomToFit.mock.lastCall ?? [];
      return { center: box?.getCenter(new Vector3()).toArray(), size: box?.getSize(new Vector3()) };
    };
  }

  beforeEach(() => useDesignerStore.setState(useDesignerStore.getInitialState()));

  it('shows the selected parts where they stand, or all without a selection', () => {
    const shown = renderFrame([part('left', -40), part('right', 40)], 5);
    fireEvent.keyDown(window, { key: 'f' });
    expect(shown().center).toEqual([0, 0, 20]);
    act(() => useDesignerStore.getState().setSelectedAssemblyPartIds(['right'], 'right'));
    fireEvent.keyDown(window, { key: 'f' });
    expect(shown().center).toEqual([40, 0, 20]);
  });

  it('shows the base of an empty build', () => {
    const shown = renderFrame([]);
    fireEvent.keyDown(window, { key: 'f' });
    expect(shown().size?.toArray()).toEqual([60, 80, 0]);
  });

  it('does not come closer than a small part needs', () => {
    const shown = renderFrame([part('pin', 0, 1)]);
    fireEvent.keyDown(window, { key: 'f' });
    expect(shown().size?.length()).toBeCloseTo(20);
  });

  it('stays still when F is pressed in a field, on a picker, or was used elsewhere', () => {
    renderFrame([part('pin', 0)]);
    render(
      <>
        <input />
        <button type="button" role="radio" aria-checked="true" />
        <button type="button" onKeyDown={(e) => e.preventDefault()} />
      </>
    );
    for (const role of ['textbox', 'radio', 'button']) {
      fireEvent.keyDown(screen.getByRole(role), { key: 'f' });
    }
    expect(zoomToFit).not.toHaveBeenCalled();
  });
});
