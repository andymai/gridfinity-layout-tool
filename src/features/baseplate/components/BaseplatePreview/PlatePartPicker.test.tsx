import { act, render } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { BoxGeometry, EventDispatcher, PerspectiveCamera, Raycaster, Scene, Vector3 } from 'three';
import { DEFAULT_BASEPLATE_PARAMS } from '@/core/baseplateDefaults';
import type { StoredBaseplateParams } from '@/core/types';
import { mm } from '@/core/types';
import type * as Dispatcher from '@/shared/help/helpJumpDispatcher';
import type * as Parts from '@/shared/components/preview/parts/PartTint';
import type { CutPlaneEquation } from '@/shared/components/preview/cutView/cutPlacement';
import type * as EditorEvents from '@/shared/analytics/posthog/editorEvents';
import { trackViewToolUsed } from '@/shared/analytics/posthog/editorEvents';
import { resetAllStores } from '@/test/testUtils';
import type { PieceMeshEntry } from '../../store/baseplatePageStore';
import { hoveredPart, selectedPart, useBaseplatePageStore } from '../../store/baseplatePageStore';
import { buildFullParams } from '../../utils/buildFullParams';
import { computeBaseplateTiling } from '../../utils/splitPlanner';
import { PlatePartPicker } from './PlatePartPicker';

const canvasEl = document.createElement('canvas');
canvasEl.getBoundingClientRect = () => new DOMRect(0, 0, 800, 600);
const camera = new PerspectiveCamera(50, 800 / 600, 0.1, 2000);
camera.position.set(0, 0, 400);
camera.updateMatrixWorld(true);
const scene = {
  ...{ camera, gl: { domElement: canvasEl }, raycaster: new Raycaster() },
  ...{ controls: new EventDispatcher<{ change: object }>(), size: { width: 800, height: 600 } },
  invalidate: vi.fn(),
  scene: new Scene(),
};
vi.mock('@react-three/fiber', () => ({ useThree: () => scene, useFrame: () => {} }));
const jump = vi.hoisted(() => vi.fn<typeof Dispatcher.jumpToHelpTarget>());
vi.mock('@/shared/help/helpJumpDispatcher', async (original) => ({
  ...(await original<typeof Dispatcher>()),
  jumpToHelpTarget: jump,
}));

type Tint = typeof Parts.PartTint;
const tinted = vi.hoisted(() => vi.fn<(props: Parameters<Tint>[0]) => void>());
vi.mock('@/shared/analytics/posthog/editorEvents', async (original) => ({
  ...(await original<typeof EditorEvents>()),
  trackViewToolUsed: vi.fn(),
}));

vi.mock('@/shared/components/preview/parts/PartTint', async (original) => {
  const { PartTint } = await original<typeof Parts>();
  return {
    PartTint: (props: Parameters<Tint>[0]) => {
      tinted(props);
      return PartTint(props);
    },
  };
});

const plate = (width: number, stored: Partial<StoredBaseplateParams> = {}) =>
  buildFullParams({ ...DEFAULT_BASEPLATE_PARAMS, ...stored }, width, 2, 42, 'end', 'end');
const PADDED = plate(4, { paddingLeft: mm(20) });

/** A slab with its top at 5 mm, in the frame of its own cells. */
function slab(x0: number, y0: number, x1: number, y1: number) {
  const box = new BoxGeometry(x1 - x0, y1 - y0, 5);
  box.translate((x0 + x1) / 2, (y0 + y1) / 2, 2.5);
  return {
    vertices: box.getAttribute('position').array as Float32Array,
    ...{ indices: Uint32Array.from(box.getIndex()?.array ?? []), normals: null },
    ...{ edgeVertices: null, error: null, timingMs: 0 },
  };
}

const store = () => useBaseplatePageStore.getState();
const picked = () => [hoveredPart(store()), selectedPart(store())];

/** Where a point of the plate's top is in the window. */
function over(x: number, y: number) {
  const at = new Vector3(x, y, 5.1).project(camera);
  return { clientX: ((at.x + 1) / 2) * 800, clientY: ((1 - at.y) / 2) * 600 };
}
function pointer(type: string, at: { clientX: number; clientY: number }): void {
  const event = new MouseEvent(type, { ...at, bubbles: true });
  Object.assign(event, { pointerId: 1, isPrimary: true, pointerType: 'mouse' });
  act(() => void (type === 'pointerup' ? window : canvasEl).dispatchEvent(event));
}
const click = (x: number, y: number): void => {
  pointer('pointerdown', over(x, y));
  pointer('pointerup', over(x, y));
};
const show = (params = PADDED, cut: CutPlaneEquation | null = null) =>
  render(
    <PlatePartPicker
      {...{ params, cut }}
      highlight="#00f"
      viewCube={false}
      onPoint={vi.fn()}
      onPlace={vi.fn()}
    />
  );

beforeEach(() => {
  resetAllStores();
  useBaseplatePageStore.setState(useBaseplatePageStore.getInitialState(), true);
  jump.mockClear();
  vi.mocked(trackViewToolUsed).mockClear();
  vi.stubGlobal('requestAnimationFrame', (run: FrameRequestCallback) => {
    run(0);
    return 0;
  });
});

describe('a plate in one piece', () => {
  beforeEach(() =>
    useBaseplatePageStore.setState((s) => {
      s.generation.mesh = slab(-104, -42, 84, 42);
    })
  );

  it('hovers the grid and the padding, and nothing beside them', () => {
    show();
    pointer('pointermove', over(10, 10));
    expect(picked()).toEqual(['grid', null]);
    pointer('pointermove', over(-94, 0));
    expect(picked()).toEqual(['padding:left', null]);
    pointer('pointermove', over(-94, 60));
    expect(picked()).toEqual([null, null]);
  });

  it('selects with a click, shows the setting, and leaves the keyboard where it is', () => {
    show();
    click(-94, 0);
    expect(picked()[1]).toBe('padding:left');
    expect(jump).toHaveBeenCalledWith(
      { surface: 'baseplate', controlId: 'bp-padding-left' },
      { focus: false, opensPanel: false, opensFolds: false }
    );
    click(-94, 0);
    expect(picked()[1]).toBeNull();
    expect(jump).toHaveBeenCalledTimes(1);
    expect(vi.mocked(trackViewToolUsed).mock.calls).toEqual([['baseplate', 'select_part']]);
  });

  it('finds nothing where the cut has taken the plate away', () => {
    show(PADDED, { normal: new Vector3(1, 0, 0), constant: 0 });
    pointer('pointermove', over(-94, 0));
    expect(picked()[0]).toBeNull();
    pointer('pointermove', over(20, 0));
    expect(picked()[0]).toBe('grid');
  });

  it('shows the parts of a setting as strong as a selected one, but under the pointer only faintly', () => {
    const { container } = show();
    const tint = (): number[] =>
      [...container.querySelectorAll('meshbasicmaterial')].map((el) =>
        Number(el.getAttribute('opacity'))
      );
    expect(tint()).toEqual([]);
    act(() => store().setLitParts(['padding:left', 'padding:right']));
    const [strong] = tint();
    pointer('pointermove', over(10, 10));
    const [faint] = tint();
    expect(strong).toBeGreaterThan(faint);
    pointer('pointerout', over(10, 10));
    click(-94, 0);
    pointer('pointerout', over(-94, 0));
    expect(tint()).toEqual([strong]);
  });

  it('hovers nothing once it is gone', () => {
    const { unmount } = show();
    pointer('pointermove', over(10, 10));
    unmount();
    expect(picked()[0]).toBeNull();
  });
});

describe('a split plate', () => {
  const setPieces = (viewMode: 'assembled' | 'exploded', withRail = false): void => {
    const tiling = computeBaseplateTiling(PADDED, 110);
    expect(tiling.pieces.map(({ label }) => label)).toEqual(['A1', 'B1']);
    const pieceMeshes = tiling.pieces.map((piece): PieceMeshEntry => {
      const half = (piece.widthUnits * 42) / 2;
      const left = withRail ? 0 : piece.paddingLeft;
      return {
        ...piece,
        ...{ offsetX: piece.gridOffsetX, offsetY: piece.gridOffsetY },
        mesh: slab(-half - left, -42, half, 42),
      };
    });
    useBaseplatePageStore.setState({ tiling, pieceMeshes, splitViewMode: viewMode });
  };

  it('selects a piece, and the padding on it', () => {
    setPieces('assembled');
    show();
    click(-40, 0);
    expect(picked()[1]).toBe('piece:A1');
    expect(store().selectedPieceLabel).toBe('A1');
    expect(jump).toHaveBeenLastCalledWith(
      expect.objectContaining({ controlId: 'bp-pieces' }),
      expect.anything()
    );
    click(40, 0);
    expect(picked()[1]).toBe('piece:B1');
    click(-94, 0);
    expect(picked()[1]).toBe('padding:left');
    expect(store().selectedPieceLabel).toBeNull();
  });

  it('does not tint a selected piece again with the grid that it is a piece of', () => {
    setPieces('assembled');
    show();
    const westernmost = (): number => {
      const { surface = [] } = tinted.mock.lastCall?.[0] ?? {};
      return Math.min(...surface.filter((_, i) => i % 3 === 0));
    };
    act(() => store().setLitParts(['grid']));
    expect(westernmost()).toBeCloseTo(-84);
    act(() => store().setSelectedPart('piece:A1'));
    expect(westernmost()).toBeCloseTo(0);
    act(() => store().setLitParts(['padding:left']));
    expect(westernmost()).toBeCloseTo(-104);
  });

  it('follows the pieces apart', () => {
    setPieces('assembled');
    show();
    pointer('pointermove', over(2, 0));
    expect(picked()[0]).toBe('piece:B1');
    act(() => setPieces('exploded'));
    pointer('pointermove', over(2, 0));
    expect(picked()[0]).toBeNull();
    pointer('pointermove', over(20, 0));
    expect(picked()[0]).toBe('piece:B1');
  });
});
