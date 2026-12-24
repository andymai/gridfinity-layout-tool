import { act, render, renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  BoxGeometry,
  BufferAttribute,
  BufferGeometry,
  EventDispatcher,
  Group,
  Mesh,
  PerspectiveCamera,
  Raycaster,
} from 'three';
import { DEFAULT_BIN_PARAMS } from '@/features/bin-designer/constants';
import { useDesignerStore } from '@/features/bin-designer/store';
import type { BinParams } from '@/features/bin-designer/types';
import type { GenerationResult } from '@/features/bin-designer/types/generation';
import { VIEW_CUBE_MARGIN } from '@/shared/components/preview/ViewCube/viewCubePlace';
import { livePin } from '@/features/bin-designer/utils/compartmentDimensions';
import { claimKeys } from '@/features/bin-designer/utils/keyClaims';
import { FeatureTag } from '@/shared/types/generation';
import { binDimensions } from '@/shared/utils/binDimensions';
import { resetAllStores } from '@/test/testUtils';
import { BIN_BODY } from '../BinMesh/binBody';
import { PartPicker } from './PartPicker';
import { usePickableBin } from './usePickableBin';

const canvasEl = document.createElement('canvas');
canvasEl.getBoundingClientRect = () =>
  ({ left: 0, top: 0, width: 800, height: 600, right: 800, bottom: 600, x: 0, y: 0 }) as DOMRect;

/** Looks at the front of the bin. Only React's side of the scene is a stand-in. */
const camera = new PerspectiveCamera(50, 800 / 600, 0.1, 2000);
camera.up.set(0, 0, 1);
camera.position.set(0, -300, 12);
camera.lookAt(0, 0, 12);
camera.updateMatrixWorld(true);

const controls = new EventDispatcher<{ change: object }>();
const scene = {
  controls,
  camera,
  gl: { domElement: canvasEl },
  size: { width: 800, height: 600 },
  invalidate: vi.fn(),
  raycaster: new Raycaster(),
};
vi.mock('@react-three/fiber', () => ({ useThree: () => scene }));
vi.mock('../CompartmentPicker', () => ({ CompartmentPicker: () => <i data-testid="sizes" /> }));

const model = new Group();
const modelRef = { current: model };
const onPoint = vi.fn();
const MIDDLE = [400, 300] as const;

/**
 * A solid block as big as the bin: enough for its outer faces. `tag` marks all of
 * them, and `drawnAs` changes only what is on screen, as colors do.
 */
function build(
  params: BinParams = DEFAULT_BIN_PARAMS,
  tag?: number,
  drawnAs: (vertices: Float32Array) => Float32Array = (v) => v
): void {
  const { outerW, outerD, totalH } = binDimensions(params);
  const block = new BoxGeometry(outerW, outerD, totalH).translate(0, 0, totalH / 2).toNonIndexed();
  const vertices = block.getAttribute('position').array as Float32Array;
  const indices = Uint32Array.from({ length: vertices.length / 3 }, (_, i) => i);
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(drawnAs(vertices), 3));
  model.clear();
  model.add(Object.assign(new Mesh(geometry), { userData: BIN_BODY }));
  const faceGroups = tag === undefined ? null : [{ start: 0, count: indices.length, tag }];
  const mesh = { vertices, indices, faceGroups } as GenerationResult;
  useDesignerStore.setState((s) => ({ params, generation: { ...s.generation, mesh } }));
}

function pointer(
  type: string,
  [x, y]: readonly [number, number],
  init: PointerEventInit = {}
): void {
  const event = new MouseEvent(type, { clientX: x, clientY: y, bubbles: true, ...init });
  for (const [key, value] of Object.entries({
    pointerId: 1,
    isPrimary: init.isPrimary ?? true,
    pointerType: init.pointerType ?? 'mouse',
  })) {
    Object.defineProperty(event, key, { value });
  }
  act(() => {
    (type === 'pointerup' ? window : canvasEl).dispatchEvent(event);
  });
}

function click(at: readonly [number, number], init?: PointerEventInit): void {
  pointer('pointerdown', at, init);
  pointer('pointerup', at, init);
}

const escape = (): boolean =>
  window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', cancelable: true }));
const ui = () => useDesignerStore.getState().ui;
const show = (viewCube = false) =>
  render(
    <PartPicker
      modelRef={modelRef}
      highlight="#3b82f6"
      cut={null}
      viewCube={viewCube}
      onPoint={onPoint}
    />
  );

beforeEach(() => {
  resetAllStores();
  useDesignerStore.setState(useDesignerStore.getInitialState());
  vi.stubGlobal('requestAnimationFrame', (run: FrameRequestCallback) => {
    run(0);
    return 0;
  });
  onPoint.mockClear();
  build();
});

describe('pointing at a part', () => {
  it('names it, says where the pointer is, and lets it go again', () => {
    show();
    pointer('pointermove', MIDDLE);
    expect(ui().hoveredPartKey).toBe('wall:front');
    expect(onPoint).toHaveBeenLastCalledWith(400, 300);
    expect(canvasEl.style.cursor).toBe('pointer');
    pointer('pointermove', [5, 5]);
    expect(ui().hoveredPartKey).toBeNull();
    expect(canvasEl.style.cursor).toBe('');
  });

  it('forgets it when the pointer leaves, turns the view, or a tool takes over', () => {
    const { unmount } = show();
    pointer('pointermove', MIDDLE);
    pointer('pointerleave', MIDDLE);
    expect(ui().hoveredPartKey).toBeNull();
    pointer('pointermove', MIDDLE);
    pointer('pointerdown', MIDDLE);
    pointer('pointermove', [460, 300], { buttons: 1 });
    expect(ui().hoveredPartKey).toBeNull();
    pointer('pointerup', [460, 300]);
    click(MIDDLE);
    expect(ui().selectedPartKey).toBe('wall:front');
    unmount();
    expect([ui().hoveredPartKey, ui().selectedPartKey]).toEqual([null, null]);
  });

  it('forgets it when a view button or a key turns the bin under a still pointer', () => {
    show();
    pointer('pointermove', MIDDLE);
    act(() => controls.dispatchEvent({ type: 'change' }));
    expect(ui().hoveredPartKey).toBeNull();
  });

  it('sees nothing through a lid', () => {
    model.add(new Mesh(new BoxGeometry(300, 2, 300).translate(0, -80, 0)));
    show();
    pointer('pointermove', MIDDLE);
    expect(ui().hoveredPartKey).toBeNull();
  });
});

describe('selecting a part', () => {
  it('takes a click, and a second click or one beside the bin lets go', () => {
    show();
    click(MIDDLE);
    expect(ui().selectedPartKey).toBe('wall:front');
    click(MIDDLE);
    expect(ui().selectedPartKey).toBeNull();
    click(MIDDLE);
    click([5, 5]);
    expect(ui().selectedPartKey).toBeNull();
  });

  it('keeps it while a click on the view cube turns the view', () => {
    show(true);
    click(MIDDLE);
    const [fromRight, fromBottom] = VIEW_CUBE_MARGIN;
    click([800 - fromRight, 600 - fromBottom]);
    expect(ui().selectedPartKey).toBe('wall:front');
  });

  it('takes a tap that rolls a little, and not a drag or a pinch', () => {
    show();
    pointer('pointerdown', MIDDLE, { pointerType: 'touch' });
    pointer('pointermove', [408, 300], { pointerType: 'touch' });
    pointer('pointerup', [408, 300], { pointerType: 'touch' });
    expect(ui().selectedPartKey).toBe('wall:front');
    act(() => useDesignerStore.getState().setSelectedPartKey(null));
    pointer('pointerdown', MIDDLE);
    pointer('pointermove', [420, 300], { buttons: 1 });
    pointer('pointerup', [420, 300]);
    pointer('pointerdown', MIDDLE);
    pointer('pointerdown', [500, 300], { isPrimary: false });
    pointer('pointerup', MIDDLE);
    expect(ui().selectedPartKey).toBeNull();
  });

  it('leaves other buttons, and Shift for measuring, alone', () => {
    show();
    click(MIDDLE, { button: 2 });
    click(MIDDLE, { shiftKey: true });
    expect(ui().selectedPartKey).toBeNull();
  });

  it('lets go on Escape, unless an open editor needs the key', () => {
    show();
    click(MIDDLE);
    const release = claimKeys(() => true);
    act(() => void escape());
    expect(ui().selectedPartKey).toBe('wall:front');
    release();
    act(() => void escape());
    expect(ui().selectedPartKey).toBeNull();
  });

  it('keeps a part of the same name through an edit, and starts a new design without one', () => {
    show();
    click(MIDDLE);
    act(() => build({ ...DEFAULT_BIN_PARAMS, height: 9 }));
    expect(ui().selectedPartKey).toBe('wall:front');
    act(() => useDesignerStore.getState().newDesign());
    expect(ui().selectedPartKey).toBeNull();
  });
});

it('shows the sizes of a selected compartment until it is let go', () => {
  const compartments = { ...DEFAULT_BIN_PARAMS.compartments, cols: 2, rows: 1, cells: [0, 1] };
  build({ ...DEFAULT_BIN_PARAMS, compartments });
  show();
  act(() => useDesignerStore.getState().setSelectedPartKey('compartment:1'));
  expect(ui().pinnedCompartmentId).toBe(1);
  act(() => useDesignerStore.getState().setSelectedPartKey(null));
  expect(ui().pinnedCompartmentId).toBeNull();
});

it('keeps the sizes of a selected compartment when the grid behind it changes', () => {
  const compartments = { ...DEFAULT_BIN_PARAMS.compartments, cols: 2, rows: 1, cells: [0, 1] };
  build({ ...DEFAULT_BIN_PARAMS, compartments });
  show();
  act(() => useDesignerStore.getState().setSelectedPartKey('compartment:0'));
  const wider = { ...compartments, cols: 3, cells: [0, 1, 2] };
  act(() => build({ ...DEFAULT_BIN_PARAMS, compartments: wider }));
  const { params } = useDesignerStore.getState();
  expect(livePin(ui(), params.compartments)).toBe(0);
});

it('knows a tagged part on a bin whose colors split the faces it is drawn with', () => {
  const handles = { ...DEFAULT_BIN_PARAMS.handles, enabled: true };
  // One triangle more at the front of the list moves every other one along.
  build({ ...DEFAULT_BIN_PARAMS, handles }, FeatureTag.HANDLE, (v) =>
    Float32Array.from([...v.slice(0, 9), ...v])
  );
  show();
  pointer('pointermove', MIDDLE);
  expect(ui().hoveredPartKey).toBe('handle');
});

it('finds the lip on a fast draft, which marks every face as unknown', () => {
  build(DEFAULT_BIN_PARAMS, FeatureTag.UNKNOWN);
  show();
  const seen = new Set<string | null>();
  for (let y = 300; y > 0; y -= 2) {
    pointer('pointermove', [400, y]);
    seen.add(ui().hoveredPartKey);
  }
  expect([...seen]).toEqual(expect.arrayContaining(['wall:front', 'lip']));
});

it('leaves a bin without a list of parts its compartment sizes', () => {
  const base = { ...DEFAULT_BIN_PARAMS.base, stackingLip: false };
  build({ ...DEFAULT_BIN_PARAMS, base, slant: { angleDeg: 15, side: 'back' } });
  const { queryByTestId } = show();
  expect(queryByTestId('sizes')).not.toBeNull();
});

it('keeps the parts of the design that the mesh on screen was built from', () => {
  const { result } = renderHook(() => usePickableBin());
  const before = result.current;
  act(() => useDesignerStore.getState().setParam('height', 9));
  expect(result.current).toBe(before);
  act(() => build(useDesignerStore.getState().params));
  expect(result.current).not.toBe(before);
});
