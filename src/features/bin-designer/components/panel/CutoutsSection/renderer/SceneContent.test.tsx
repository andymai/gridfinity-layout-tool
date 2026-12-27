import { describe, it, expect, vi } from 'vitest';
import type { ComponentProps } from 'react';
import * as THREE from 'three';
import type { Cutout } from '@/features/bin-designer/types';
import { mountScene, type MountedScene } from '@/test/mountScene';
import { SceneContent } from './SceneContent';
import {
  STROKE_WIDTH_DEFAULT_PX,
  STROKE_WIDTH_GROUPED_PX,
  STROKE_WIDTH_SELECTED_PX,
} from './constants';

type SceneProps = ComponentProps<typeof SceneContent>;

const rectangle: Cutout = {
  id: 'a',
  shape: 'rectangle',
  x: 20,
  y: 20,
  width: 40,
  depth: 30,
  cutDepth: 5,
  rotation: 0,
  cornerRadius: 0,
  label: '',
  groupId: null,
};

const corner = (x: number, y: number) => ({
  x,
  y,
  handleIn: null,
  handleOut: null,
  symmetric: false,
});
const triangle = [corner(0, 0), corner(40, 0), corner(0, 30)];
const path: Cutout = { ...rectangle, shape: 'path', path: triangle };

const empty: SceneProps = {
  cutouts: [],
  binWidth: 80,
  binDepth: 80,
  binColor: '#d4d8dc',
  selection: new Set(),
  preview: new Map(),
  mode: { type: 'idle' },
  isDragging: false,
  isInteracting: false,
  selectedCutout: null,
  tooltipInfo: null,
  groupBounds: null,
  drawingPreview: null,
  pathDrawingPreview: null,
  activeGuides: [],
  marqueeWorld: null,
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

/** The size of each drawn part, in mm on the board. */
const sizes = ({ state }: MountedScene): number[][] => {
  const found: number[][] = [];
  state().scene.traverse((object) => {
    const { geometry } = object as Partial<THREE.Mesh>;
    if (!geometry) return;
    geometry.computeBoundingBox();
    const box = geometry.boundingBox;
    if (box) found.push([...box.min.toArray(), ...box.max.toArray()]);
  });
  return found;
};

/** The thickness of the outline of each shape, in mm on the board. */
const outlines = ({ state }: MountedScene): unknown[] => {
  const found: unknown[] = [];
  state().scene.traverse((object) => {
    const { material } = object as Partial<THREE.Mesh>;
    if (!(material instanceof THREE.ShaderMaterial)) return;
    if ('u_strokeWidth' in material.uniforms) found.push(material.uniforms.u_strokeWidth.value);
  });
  return found;
};

const group = (groupOp: Cutout['groupOp']): Cutout[] => [
  { ...rectangle, groupId: 'g', groupOp },
  { ...rectangle, id: 'b', shape: 'circle', x: 40, width: 30, groupId: 'g', groupOp },
];
const repeated: Cutout = {
  ...rectangle,
  width: 10,
  array: {
    mode: 'grid',
    cols: 2,
    rows: 1,
    pitchX: 15,
    pitchY: 15,
    count: 1,
    radius: 10,
    startAngle: 0,
    rotateToCenter: false,
  },
};

describe('SceneContent', () => {
  // The camera takes a zoom in an effect, after the parts of the scene rendered.
  describe.each<[string, Partial<SceneProps>]>([
    ['the dots of an empty board', {}],
    [
      'the handles of a selected shape',
      { cutouts: [rectangle], selection: new Set(['a']), selectedCutout: rectangle },
    ],
    [
      'the handles of several selected shapes',
      {
        groupBounds: {
          ...rectangle,
          id: '__group__',
          shape: 'rectangle',
          topOffset: 0,
          groupId: null,
        },
      },
    ],
    [
      'the points of an open path',
      {
        cutouts: [path],
        mode: {
          type: 'vertex-editing',
          cutoutId: 'a',
          ring: 0,
          selectedPointIndex: null,
          dragTarget: null,
        },
      },
    ],
    [
      'the points of a path being drawn',
      { pathDrawingPreview: { points: triangle, cursorX: 5, cursorY: 5, canClose: true } },
    ],
    [
      'the ends of an alignment guide',
      { isDragging: true, activeGuides: [{ axis: 'x', position: 20, state: 'aligned' }] },
    ],
    [
      'the ruler line',
      {
        rulerMeasurement: {
          startX: 0,
          startY: 0,
          endX: 30,
          endY: 40,
          distance: 50,
          deltaX: 30,
          deltaY: 40,
        },
      },
    ],
  ])('after a change of zoom', (part, props) => {
    it(`draws ${part} at the new zoom at once`, async () => {
      const at = (externalZoom: number) => (
        <SceneContent {...empty} {...props} externalZoom={externalZoom} />
      );
      const mounted = await mountScene(at(1));
      const before = sizes(mounted);

      await mounted.render(at(2));
      const after = sizes(mounted);

      expect(after).not.toEqual(before);
      await mounted.render(at(2));
      expect(sizes(mounted)).toEqual(after);
    });
  });

  // A union member is a fill and a stroke. A subtract member is a stroke only.
  it.each<[string, Cutout[], number, number]>([
    ['a loose shape', [rectangle], 1, STROKE_WIDTH_DEFAULT_PX],
    ['a repeated shape', [repeated], 2, STROKE_WIDTH_DEFAULT_PX],
    ['a union group', group('union'), 4, STROKE_WIDTH_GROUPED_PX],
    ['a subtract group', group('subtract'), 2, STROKE_WIDTH_GROUPED_PX],
  ])(
    'keeps the outline of %s as thick on the screen after a change of zoom',
    async (_shape, cutouts, count, px) => {
      const at = (externalZoom: number, selection: ReadonlySet<string> = new Set()) => (
        <SceneContent
          {...empty}
          cutouts={cutouts}
          selection={selection}
          externalZoom={externalZoom}
        />
      );
      const thick = (mm: number) => Array<number>(count).fill(mm);
      const mounted = await mountScene(at(2));
      expect(outlines(mounted)).toEqual(thick(px / 2));

      await mounted.render(at(8));
      expect(outlines(mounted)).toEqual(thick(px / 8));

      const all = new Set(cutouts.map((cutout) => cutout.id));
      await mounted.render(at(8, all));
      await mounted.render(at(2, all));
      expect(outlines(mounted)).toEqual(thick(STROKE_WIDTH_SELECTED_PX / 2));
    }
  );

  it('hands a new zoom to the snapping at once', async () => {
    const zoomRef = { current: 0 };
    const at = (externalZoom: number) => (
      <SceneContent {...empty} externalZoom={externalZoom} zoomRef={zoomRef} />
    );
    const mounted = await mountScene(at(1));

    await mounted.render(at(2));

    expect(zoomRef.current).toBe(2);
  });
});
