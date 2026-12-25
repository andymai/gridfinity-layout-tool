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
  Ray,
  Raycaster,
  Scene,
  Vector3,
} from 'three';
import { useSettingsStore } from '@/core/store/settings';
import { DEFAULT_BIN_PARAMS } from '@/features/bin-designer/constants';
import { useDesignerStore } from '@/features/bin-designer/store';
import type { BinParams } from '@/features/bin-designer/types';
import type { GenerationResult } from '@/features/bin-designer/types/generation';
import type { CutPlaneEquation } from '@/shared/components/preview/cutView/cutPlacement';
import { createUniformGrid } from '@/features/bin-designer/utils/compartments';
import { livePin } from '@/features/bin-designer/utils/compartmentDimensions';
import { claimKeys } from '@/features/bin-designer/utils/keyClaims';
import { FeatureTag } from '@/shared/types/generation';
import { binDimensions } from '@/shared/utils/binDimensions';
import type * as EditorEvents from '@/shared/analytics/posthog/editorEvents';
import { trackViewToolUsed } from '@/shared/analytics/posthog/editorEvents';
import { resetAllStores } from '@/test/testUtils';
import { DEFAULT_WALL_LABEL_SLOTS } from '@/shared/utils/wallLabelSlotPlan';
import type { LabelPlateMeshData } from '@/shared/types/generation';
import { BIN_BODY, binPiece } from '../BinMesh/binBody';
import { loosePart } from '../loosePart';
import { seatedPose } from '../LabelPlateMeshes/platePoses';
import { seatedPlate } from '../LabelPlateMeshes/seatedPlate';
import { SnowCover } from '@/shared/components/preview/Snow/snowCover';
import { SnowCoverContext } from '@/shared/components/preview/Snow/snowCoverContext';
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
  scene: new Scene(),
};
vi.mock('@react-three/fiber', () => ({ useThree: () => scene, useFrame: () => {} }));
vi.mock('@/shared/analytics/posthog/editorEvents', async (original) => ({
  ...(await original<typeof EditorEvents>()),
  trackViewToolUsed: vi.fn(),
}));
vi.mock('../CompartmentPicker', () => ({ CompartmentPicker: () => <i data-testid="sizes" /> }));

const model = new Group();
const modelRef = { current: model };
const onPoint = vi.fn();
const onUnpickable = vi.fn();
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
const show = (viewCube = false, cut: CutPlaneEquation | null = null, inPieces = false) =>
  render(
    <PartPicker
      modelRef={modelRef}
      inPieces={inPieces}
      highlight="#3b82f6"
      cut={cut}
      plateSlideMm={0}
      viewCube={viewCube}
      onPoint={onPoint}
      onUnpickable={onUnpickable}
      onPlace={vi.fn()}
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
  onUnpickable.mockClear();
  vi.mocked(trackViewToolUsed).mockClear();
  scene.camera = camera;
  build();
});

/** In front of the front wall, where a label slot holds one. */
function addPlate(over: Partial<LabelPlateMeshData>): void {
  const slab = new BoxGeometry(36, 11, 1).toNonIndexed();
  const vertices = slab.getAttribute('position').array as Float32Array;
  const plate: LabelPlateMeshData = {
    ...{ vertices, normals: vertices, triangleCount: 12, widthMm: 36 },
    indices: Uint32Array.from({ length: 36 }, (_, i) => i),
    ...{ seatX: 0, seatY: -50, seatZ: 12, slideY: -1 },
    ...over,
  };
  const seat = seatedPose(plate, 0);
  const drawn = new Mesh(slab);
  drawn.userData = seatedPlate(plate);
  drawn.position.set(...seat.position);
  drawn.rotation.x = (seat.pitchDeg * Math.PI) / 180;
  model.add(drawn);
  useDesignerStore.setState((s) => {
    const mesh = { ...s.generation.mesh, labelPlates: { plates: [plate], omittedCount: 0 } };
    return { generation: { ...s.generation, mesh: mesh as GenerationResult } };
  });
}

describe('a label plate', () => {
  const SLOTS = { ...DEFAULT_WALL_LABEL_SLOTS, enabled: true };
  it('stands for the slot, the tab or the cutout that it sits in', () => {
    build({ ...DEFAULT_BIN_PARAMS, height: 6, wallLabelSlots: SLOTS });
    addPlate({ standing: true, slideZ: 1 });
    show();
    click(MIDDLE);
    expect(ui().selectedPartKey).toBe('labelSlot');
  });

  it('is lit up with it, unless it is not on screen', () => {
    build({ ...DEFAULT_BIN_PARAMS, height: 6, wallLabelSlots: SLOTS });
    addPlate({ standing: true, slideZ: 1 });
    const lit = () => renderHook(() => usePickableBin(false)).result.current?.plates.length;
    expect(lit()).toBe(1);
    act(() => useDesignerStore.getState().setShowLabelPlates(false));
    expect(lit()).toBe(0);
  });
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

  it('forgets it when the pointer leaves or turns the view, and as the canvas goes', () => {
    const { unmount } = show();
    pointer('pointermove', MIDDLE);
    pointer('pointerout', MIDDLE);
    expect(ui().hoveredPartKey).toBeNull();
    pointer('pointermove', MIDDLE);
    pointer('pointerdown', MIDDLE);
    pointer('pointermove', [460, 300], { buttons: 1 });
    expect(ui().hoveredPartKey).toBeNull();
    pointer('pointerup', [460, 300]);
    click(MIDDLE);
    pointer('pointermove', MIDDLE);
    unmount();
    expect([ui().hoveredPartKey, ui().selectedPartKey]).toEqual([null, 'wall:front']);
  });

  it('forgets it when another bin lands under a still pointer', () => {
    show();
    pointer('pointermove', MIDDLE);
    expect(ui().hoveredPartKey).toBe('wall:front');
    act(() => build({ ...DEFAULT_BIN_PARAMS, height: 2 }));
    expect(ui().hoveredPartKey).toBeNull();
    expect(canvasEl.style.cursor).toBe('');
  });

  it('sees nothing through a lid', () => {
    model.add(new Mesh(new BoxGeometry(300, 2, 300).translate(0, -80, 0)));
    show();
    pointer('pointermove', MIDDLE);
    expect(ui().hoveredPartKey).toBeNull();
  });
});

function inSnow(): SnowCover {
  const cover = new SnowCover();
  render(
    <SnowCoverContext value={cover}>
      <PartPicker
        modelRef={modelRef}
        inPieces={false}
        highlight="#3b82f6"
        cut={null}
        plateSlideMm={0}
        viewCube={false}
        onPoint={onPoint}
        onUnpickable={onUnpickable}
        onPlace={vi.fn()}
      />
    </SnowCoverContext>
  );
  return cover;
}

describe('the thin edge of a wall cutout', () => {
  const { walls } = DEFAULT_BIN_PARAMS;
  const { outerD, totalH } = binDimensions(DEFAULT_BIN_PARAMS);
  type Edge = readonly [side: 'front' | 'back', from: number, to: number];
  const yOf = (side: Edge[0]): number => (outerD / 2 + 0.01) * (side === 'front' ? -1 : 1);

  function addEdges(edges: readonly Edge[], solidTag: number = FeatureTag.BASE): void {
    const cut = edges.map(([side]) => [side, { ...walls.left, enabled: true }]);
    const params = {
      ...DEFAULT_BIN_PARAMS,
      walls: { ...walls, enabled: true, ...Object.fromEntries(cut) },
    };
    build(params, FeatureTag.UNKNOWN);
    const block = useDesignerStore.getState().generation.mesh;
    if (!block?.vertices || !block.indices) throw new Error('no block');
    const strips = edges.flatMap(([side, a, b]) => {
      const y = yOf(side);
      return [-9, y, a, 9, y, a, 9, y, b, -9, y, a, 9, y, b, -9, y, b];
    });
    const vertices = Float32Array.from([...block.vertices, ...strips]);
    const indices = Uint32Array.from({ length: vertices.length / 3 }, (_, i) => i);
    const solid = block.indices.length;
    const faceGroups = [
      { start: 0, count: solid, tag: solidTag },
      { start: solid, count: 6 * edges.length, tag: FeatureTag.WALL_CUTOUT },
    ];
    const geometry = new BufferGeometry();
    geometry.setAttribute('position', new BufferAttribute(vertices, 3));
    model.clear();
    model.add(Object.assign(new Mesh(geometry), { userData: BIN_BODY }));
    const mesh = { ...block, vertices, indices, faceGroups } as GenerationResult;
    useDesignerStore.setState((s) => ({ generation: { ...s.generation, mesh } }));
  }
  /** About 2 px high, level with the middle of the view. */
  const addEdge = (side: Edge[0], solidTag?: number): void =>
    addEdges([[side, 12, 12.8]], solidTag);
  const below = (px: number) => [MIDDLE[0], MIDDLE[1] + px] as const;
  const onScreen = (side: Edge[0], z: number): number =>
    (1 - new Vector3(0, yOf(side), z).project(camera).y) * 300;

  it('takes a pointer that just misses it', () => {
    addEdge('front');
    show();
    pointer('pointermove', below(4));
    expect(ui().hoveredPartKey).toBe('wallCutout:front');
    pointer('pointermove', below(9));
    expect(ui().hoveredPartKey).not.toBe('wallCutout:front');
  });

  it.each([9, 12, -12])('gives a finger more room, %i px off', (px) => {
    addEdge('front');
    show();
    click(below(px), { pointerType: 'touch' });
    expect(ui().selectedPartKey).toBe('wallCutout:front');
  });

  it('leaves a pointer that is right on another thin part alone', () => {
    addEdge('front', FeatureTag.LIP);
    show();
    click(below(4), { pointerType: 'touch' });
    expect(ui().selectedPartKey).toBe('lip');
  });

  it('is found behind the edge of a wall that a cut took away', () => {
    const z = totalH + 6;
    addEdges([
      ['front', z - 9, z + 9],
      ['back', z, z + 0.8],
    ]);
    show(false, { normal: { x: 0, y: 1, z: 0 }, constant: 0 });
    pointer('pointermove', [400, onScreen('back', z) + 3]);
    expect(ui().hoveredPartKey).toBe('wallCutout:back');
  });

  it.each([
    ['is found in front of snow', 400, true],
    ['stays out of reach under snow', 200, false],
  ])('%s', (_, distance, found) => {
    const z = totalH + 6;
    addEdges([['front', z, z + 0.8]]);
    const cover = inSnow();
    const ray = new Ray(new Vector3(0, 0, 100), new Vector3(0, 0, -1));
    vi.spyOn(cover, 'through').mockReturnValue({ ray, distance });
    pointer('pointermove', [400, onScreen('front', z) + 3]);
    expect(ui().hoveredPartKey === 'wallCutout:front').toBe(found);
    expect(ui().hoveredPartKey).not.toBeNull();
  });

  it('stays out of reach behind the bin', () => {
    addEdge('back');
    show();
    pointer('pointermove', below(1));
    expect(ui().hoveredPartKey).not.toBe('wallCutout:back');
  });
});

describe('what the panel lights up', () => {
  const point = (...path: string[]): void =>
    act(() => useDesignerStore.getState().setPointedSettings(path));
  const tints = (container: HTMLElement): string[] =>
    [...container.querySelectorAll('meshbasicmaterial')].map(
      (el) => el.getAttribute('opacity') ?? ''
    );

  it('shows the parts of a setting as strong as a selected one, but under the pointer only faintly', () => {
    const { container } = show();
    expect(tints(container)).toEqual([]);
    point('bd-walls');
    const [strong] = tints(container);
    pointer('pointermove', MIDDLE);
    const [faint] = tints(container);
    expect(Number(strong)).toBeGreaterThan(Number(faint));
    pointer('pointerout', MIDDLE);
    point();
    expect(tints(container)).toEqual([]);
  });

  it.each([
    ['two compartments', [0, 1]],
    ['one, merged from two', [0, 0]],
  ])('waits for the new compartments after the grid has changed from %s', (_, cells) => {
    const compartments = { ...DEFAULT_BIN_PARAMS.compartments, cols: 2, rows: 1, cells };
    build({ ...DEFAULT_BIN_PARAMS, compartments });
    const { container } = show();
    point('bd-interior');
    expect(tints(container)).not.toEqual([]);
    const wider = { ...compartments, cols: 3, cells: [0, 1, 2] };
    act(() => useDesignerStore.setState((s) => ({ params: { ...s.params, compartments: wider } })));
    expect(tints(container)).toEqual([]);
  });

  it('does not tint the selected part twice', () => {
    const { container } = show();
    act(() => useDesignerStore.getState().setSelectedPartKey('lip'));
    const before = tints(container);
    point('bd-top-rim');
    expect(tints(container)).toEqual(before);
  });
});

describe('selecting a part', () => {
  it('counts a click that selects, and not one that lets go', () => {
    show();
    click(MIDDLE);
    expect(vi.mocked(trackViewToolUsed).mock.calls).toEqual([['designer', 'select_part']]);
    click(MIDDLE);
    expect(trackViewToolUsed).toHaveBeenCalledOnce();
  });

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

describe('a new grid of compartments', () => {
  const grid = (cols: number, rows: number, cells: number[]): BinParams => ({
    ...DEFAULT_BIN_PARAMS,
    compartments: { ...DEFAULT_BIN_PARAMS.compartments, cols, rows, cells },
  });
  const select = (key: string): void =>
    act(() => useDesignerStore.getState().setSelectedPartKey(key));

  it('keeps a compartment that only got another size, on a finer grid', () => {
    build(grid(2, 1, [0, 1]));
    show();
    select('compartment:1');
    act(() => useDesignerStore.setState({ params: grid(5, 1, [0, 0, 1, 1, 1]) }));
    expect(ui().selectedPartKey).toBe('compartment:1');
    act(() => useDesignerStore.setState({ params: grid(3, 1, [0, 1, 2]) }));
    expect(ui().selectedPartKey).toBeNull();
  });

  it('lets go of a compartment or divider, whose name now means another one', () => {
    build(grid(3, 1, [0, 1, 2]));
    show();
    select('compartment:1');
    act(() => useDesignerStore.setState({ params: grid(3, 1, [0, 0, 1]) }));
    expect([ui().selectedPartKey, ui().pinnedCompartmentId]).toEqual([null, null]);
    select('divider:y:2:0');
    act(() => useDesignerStore.setState({ params: grid(1, 3, [0, 0, 1]) }));
    expect(ui().selectedPartKey).toBeNull();
  });

  it('keeps a divider that was selected along with its grid', () => {
    build(grid(1, 1, [0]));
    show();
    act(() => {
      useDesignerStore.setState({ params: grid(2, 1, [0, 1]) });
      useDesignerStore.getState().setSelectedPartKey('divider:y:1:0');
    });
    expect(ui().selectedPartKey).toBe('divider:y:1:0');
    act(() => useDesignerStore.setState({ params: grid(3, 1, [0, 1, 2]) }));
    expect(ui().selectedPartKey).toBeNull();
  });

  it('offers no compartment or divider of the old one while the new one is on its way', () => {
    // From above, onto the floor.
    const above = new PerspectiveCamera(50, 800 / 600, 0.1, 2000);
    above.position.set(0, 0, 300);
    above.updateMatrixWorld(true);
    scene.camera = above;
    const before = grid(1, 1, [0]);
    const toFloor = (v: Float32Array) => v.map((n, i) => (i % 3 === 2 && n > 0 ? 7 : n));
    build(before, undefined, toFloor);
    show();
    pointer('pointermove', MIDDLE);
    expect(ui().hoveredPartKey).toBe('inside');

    act(() => build(grid(3, 1, [0, 1, 2]), undefined, toFloor));
    pointer('pointermove', MIDDLE);
    expect(ui().hoveredPartKey).toBe('compartment:1');
    act(() => useDesignerStore.setState({ params: grid(3, 1, [0, 0, 1]) }));
    click(MIDDLE);
    expect([ui().hoveredPartKey, ui().selectedPartKey]).toEqual([null, null]);
    act(() => build(grid(3, 1, [0, 0, 1]), undefined, toFloor));
    click(MIDDLE);
    expect(ui().selectedPartKey).toBe('compartment:0');
  });

  it('keeps a wall, and a compartment through an edit that leaves the grid alone', () => {
    build(grid(2, 1, [0, 1]));
    show();
    select('wall:front');
    act(() => useDesignerStore.setState({ params: grid(3, 1, [0, 1, 2]) }));
    expect(ui().selectedPartKey).toBe('wall:front');
    select('compartment:1');
    act(() => build({ ...grid(3, 1, [0, 1, 2]), height: 9 }));
    expect(ui().selectedPartKey).toBe('compartment:1');
    expect(livePin(ui(), useDesignerStore.getState().params.compartments)).toBe(1);
  });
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

it('waits for the build that is running when a tool gives the pointer back', () => {
  act(() => {
    useDesignerStore.getState().setParam('height', 9);
    useDesignerStore.getState().setGenerationStatus('generating');
  });
  const { result } = renderHook(() => usePickableBin(false));
  expect(result.current).toBeNull();
  act(() => build(useDesignerStore.getState().params));
  expect(result.current).not.toBeNull();
});

it('has no label slots where the nozzle leaves no room for them', () => {
  const params: BinParams = {
    ...DEFAULT_BIN_PARAMS,
    gridUnitMm: 38.4,
    wallLabelSlots: { ...DEFAULT_WALL_LABEL_SLOTS, enabled: true },
  };
  const slots = () => {
    act(() => build(params));
    const { result, unmount } = renderHook(() => usePickableBin(false));
    const found = result.current?.parts.some(({ kind }) => kind === 'labelSlot');
    unmount();
    return found;
  };
  expect(slots()).toBe(true);
  const { settings, updateSetting } = useSettingsStore.getState();
  act(() => updateSetting('printSettings', { ...settings.printSettings, nozzleSizeMm: 0.8 }));
  expect(slots()).toBe(false);
});

it('keeps the parts of the design that the mesh on screen was built from', () => {
  const { result } = renderHook(() => usePickableBin(false));
  const before = result.current;
  act(() => useDesignerStore.getState().setParam('height', 9));
  expect(result.current).toBe(before);
  act(() => build(useDesignerStore.getState().params));
  expect(result.current).not.toBe(before);
});

describe('a part that is printed apart', () => {
  const D = DEFAULT_BIN_PARAMS;
  const WITH_LID: BinParams = { ...D, lid: { ...D.lid, enabled: true } };
  /** In front of the bin, so that it is what the pointer meets. */
  function addLid(): void {
    const lid = new Mesh(new BoxGeometry(60, 4, 30).translate(0, -60, 12));
    model.add(Object.assign(lid, { userData: loosePart('lid') }));
    lid.updateMatrixWorld();
  }

  it('is the one that its mesh was marked with', () => {
    build(WITH_LID);
    addLid();
    show();
    pointer('pointermove', MIDDLE);
    expect(ui().hoveredPartKey).toBe('lid');
    click(MIDDLE);
    expect(ui().selectedPartKey).toBe('lid');
  });

  it('has nothing once the design no longer has it', () => {
    build();
    addLid();
    show();
    pointer('pointermove', MIDDLE);
    expect(ui().hoveredPartKey).toBeNull();
  });
});

describe('a bin in pieces', () => {
  const WIDE: BinParams = { ...DEFAULT_BIN_PARAMS, width: 4, depth: 2 };
  const HALVES = ['A', 'B'] as const;

  /** Two halves, side by side as blocks, each in a frame of its own. */
  function cutInTwo(params: BinParams, mode: 'assembled' | 'exploded', tag?: number): void {
    build(params);
    model.clear();
    const { outerW, outerD, totalH } = binDimensions(params);
    const half = new BoxGeometry(outerW / 2, outerD, totalH).translate(0, 0, totalH / 2);
    const vertices = half.toNonIndexed().getAttribute('position').array as Float32Array;
    const indices = Uint32Array.from({ length: vertices.length / 3 }, (_, i) => i);
    const splitPieceMeshes = HALVES.map((label, i) => ({
      ...{ label, col: i + 1, row: 1, widthUnits: params.width / 2, depthUnits: params.depth },
      ...{ offsetX: (i * params.width) / 2, offsetY: 0, builtFrom: params },
      mesh: {
        ...{ vertices, indices, normals: null, edgeVertices: null },
        ...(tag === undefined ? {} : { faceGroups: [{ start: 0, count: indices.length, tag }] }),
      },
    }));
    const apart = mode === 'exploded' ? 5 : 0;
    HALVES.forEach((label, col) => {
      const side = col * 2 - 1;
      const drawn = new Mesh(half.clone().translate((side * outerW) / 4, 0, 0));
      drawn.userData = binPiece(label);
      drawn.position.x = side * apart;
      drawn.updateMatrixWorld();
      model.add(drawn);
    });
    act(() =>
      useDesignerStore.setState((s) => ({
        ui: { ...s.ui, splitPieceMeshes, splitViewMode: mode },
      }))
    );
  }
  const tinted = (): number[] => {
    const { result } = renderHook(() => usePickableBin(true));
    return result.current?.bodies.map(({ shift }) => shift[0]) ?? [];
  };

  it.each(['assembled', 'exploded'] as const)(
    'has the parts of the whole bin on every piece, %s',
    (mode) => {
      cutInTwo(WIDE, mode);
      show(false, null, true);
      for (const x of [340, 460]) {
        click([x, MIDDLE[1]]);
        expect(ui().selectedPartKey, `${x} px`).toBe('wall:front');
        click([x, MIDDLE[1]]);
        expect(ui().selectedPartKey).toBeNull();
      }
      expect(tinted()).toEqual(mode === 'exploded' ? [-5, 5] : [0, 0]);
    }
  );

  it('has nothing between two that are apart', () => {
    cutInTwo(WIDE, 'exploded');
    show(false, null, true);
    pointer('pointermove', MIDDLE);
    expect(ui().hoveredPartKey).toBeNull();
  });

  it('reads the tags of the piece under the pointer', () => {
    const handles = { ...WIDE.handles, enabled: true };
    cutInTwo({ ...WIDE, handles }, 'assembled', FeatureTag.HANDLE);
    show(false, null, true);
    pointer('pointermove', [460, MIDDLE[1]]);
    expect(ui().hoveredPartKey).toBe('handle');
  });

  it('keeps the design that the whole bin was built from, once it fits in one piece again', () => {
    cutInTwo(WIDE, 'assembled');
    const { result, rerender } = renderHook(({ cut }) => usePickableBin(cut), {
      initialProps: { cut: true },
    });
    act(() => useDesignerStore.getState().setParam('width', 2));
    rerender({ cut: false });
    expect(result.current?.params.width).toBe(4);
    act(() => build(useDesignerStore.getState().params));
    expect(result.current?.params.width).toBe(2);
  });

  it('reads old pieces by the design that they were cut from, also when it looks in later', () => {
    cutInTwo(WIDE, 'assembled');
    act(() => build({ ...WIDE, width: 6 }));
    const { result } = renderHook(() => usePickableBin(true));
    expect(result.current?.params.width).toBe(4);
  });

  it('offers no compartment sizes, which are drawn on the whole bin', () => {
    const base = { ...WIDE.base, stackingLip: false };
    cutInTwo({ ...WIDE, base, slant: { angleDeg: 15, side: 'back' } }, 'assembled');
    expect(show(false, null, true).queryByTestId('sizes')).toBeNull();
  });
});

describe('a slanted bin, which has no parts to select', () => {
  const SLANTED: BinParams = {
    ...DEFAULT_BIN_PARAMS,
    base: { ...DEFAULT_BIN_PARAMS.base, stackingLip: false },
    slant: { angleDeg: 15, side: 'back' },
  };
  const compartments = createUniformGrid(2, 1, 1.2);
  const lookFrom = (z: number): void => {
    const camera = new PerspectiveCamera(50, 800 / 600, 0.1, 2000);
    camera.position.set(0, 0, z);
    camera.lookAt(0, 0, 0);
    camera.updateMatrixWorld(true);
    scene.camera = camera;
  };

  it('says where a click landed on it', () => {
    build(SLANTED);
    show();
    click(MIDDLE);
    expect(onUnpickable).toHaveBeenCalledExactlyOnceWith(...MIDDLE);
    expect(trackViewToolUsed).toHaveBeenCalledExactlyOnceWith('designer', 'pick_hint');
    expect(ui().selectedPartKey).toBeNull();
    click([10, 10]);
    expect(onUnpickable).toHaveBeenCalledOnce();
  });

  it('leaves an opening to its sizes, but not the divider beside it', () => {
    build({ ...SLANTED, compartments });
    lookFrom(400);
    show();
    click([MIDDLE[0] + 20, MIDDLE[1]]);
    expect(onUnpickable).not.toHaveBeenCalled();
    click(MIDDLE);
    expect(onUnpickable).toHaveBeenCalledOnce();
  });

  it('shows no sizes from below, and says so there too', () => {
    build({ ...SLANTED, compartments });
    lookFrom(-400);
    show();
    click(MIDDLE);
    expect(onUnpickable).toHaveBeenCalledOnce();
  });

  it('has no sizes to leave the inside to without compartments', () => {
    build(SLANTED);
    lookFrom(400);
    show();
    click(MIDDLE);
    expect(onUnpickable).toHaveBeenCalledOnce();
  });

  it('is the only bin that says so', () => {
    // Drawn with the bin, but no part of it.
    const extra = new Mesh(new BoxGeometry(60, 60, 20).translate(0, 0, 100));
    model.add(extra);
    show();
    const [x, y] = [400, 90] as const;
    click([x, y]);
    expect(ui().selectedPartKey).toBeNull();
    expect(onUnpickable).not.toHaveBeenCalled();
    act(() => build(SLANTED));
    model.add(extra);
    click([x, y]);
    expect(onUnpickable).toHaveBeenCalledOnce();
  });
});

describe('snow on the bin', () => {
  it('names what lies under the snow, not what is behind it', () => {
    const cover = inSnow();
    pointer('pointermove', MIDDLE);
    expect(ui().hoveredPartKey).not.toBeNull();
    // Straight down beside the bin, where there is no part.
    const ray = new Ray(new Vector3(500, 0, 100), new Vector3(0, 0, -1));
    vi.spyOn(cover, 'through').mockReturnValue({ ray, distance: 10 });
    pointer('pointermove', MIDDLE);
    expect(ui().hoveredPartKey).toBeNull();
  });

  it('leaves a part in front of the snow alone', () => {
    const cover = inSnow();
    const ray = new Ray(new Vector3(500, 0, 100), new Vector3(0, 0, -1));
    vi.spyOn(cover, 'through').mockReturnValue({ ray, distance: 1e4 });
    pointer('pointermove', MIDDLE);
    expect(ui().hoveredPartKey).toBe('wall:front');
  });

  it('is tinted for a part under the pointer, and melts for a selected one', () => {
    const cover = inSnow();
    pointer('pointermove', MIDDLE);
    expect(cover.marks.map(({ melts }) => melts)).toEqual([false]);
    click(MIDDLE);
    expect(cover.marks.map(({ melts }) => melts)).toEqual([true]);
    act(() => void escape());
    expect(cover.marks.every(({ melts }) => !melts)).toBe(true);
  });
});
