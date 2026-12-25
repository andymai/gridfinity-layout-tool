import type { ReactElement, ReactNode } from 'react';
import { render } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useDesignerStore } from '@/features/bin-designer/store';
import {
  DEFAULT_BIN_PARAMS,
  DEFAULT_GENERATION_STATE,
  DEFAULT_UI_STATE,
} from '@/features/bin-designer/constants';
import type { BinParams, Cutout } from '@/features/bin-designer/types';
import { resetAllStores } from '@/test/testUtils';
import { BinMesh } from './BinMesh';
import { DetachableFeetMesh } from './DetachableFeetMesh';
import { KnifeRestMesh } from './KnifeRestMesh';
import { LidMesh } from './LidMesh';
import { SlantSupportMesh } from './SlantSupportMesh';
import { SlideTrayMesh } from './SlideTrayMesh';
import { SplitBinMeshes } from './SplitBinMeshes/SplitBinMeshes';
import { StackPlateMesh } from './StackPlateMesh';

vi.mock('@react-three/fiber', () => ({
  useThree: () => ({ invalidate: vi.fn() }),
  useFrame: vi.fn(),
  extend: vi.fn(),
}));
vi.mock('@react-three/drei', () => ({
  Detailed: ({ children }: { children: ReactNode }) => <>{children}</>,
  Text: () => null,
}));

const tri = {
  vertices: new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]),
  normals: new Float32Array([0, 0, 1, 0, 0, 1, 0, 0, 1]),
  indices: new Uint32Array([0, 1, 2]),
  edgeVertices: new Float32Array([0, 0, 0, 1, 0, 0]),
};
const part = { ...tri, triangleCount: 1 };

const knifeSlot: Cutout = {
  id: 'k1',
  shape: 'knifeSlot',
  x: 20,
  y: 16,
  width: 215,
  depth: 3.8,
  cutDepth: 51,
  rotation: 0,
  cornerRadius: 0,
  label: '',
  groupId: null,
  knife: {
    bladeLengthMm: 205,
    heelHeightMm: 47,
    spineThicknessMm: 2.3,
    handleWidthMm: 23,
    handleHeightMm: 23,
    openEnd: 'end',
  },
};
const knifeBlock: Partial<BinParams> = {
  width: 6,
  depth: 1,
  height: 8,
  base: { ...DEFAULT_BIN_PARAMS.base, solid: true },
  cutouts: [knifeSlot],
  knifeRest: { enabled: true },
};

const PARTS: [string, (color: string) => ReactElement, Partial<BinParams>?][] = [
  ['bin', (color) => <BinMesh color={color} wireframe={false} />],
  ['bin in pieces', (color) => <SplitBinMeshes color={color} wireframe={false} />],
  ['lid', (color) => <LidMesh color={color} lidOffsetMm={0} />],
  ['stack plate', (color) => <StackPlateMesh color={color} lidOffsetMm={0} />],
  ['feet', (color) => <DetachableFeetMesh color={color} offsetMm={0} wireframe={false} />],
  ['tray', (color) => <SlideTrayMesh color={color} lidOffsetMm={0} wireframe={false} />],
  ['knife rest', (color) => <KnifeRestMesh color={color} offsetMm={0} />, knifeBlock],
  [
    'slant support',
    (color) => <SlantSupportMesh color={color} />,
    { slant: { angleDeg: 45, side: 'back', endSupport: true } },
  ],
];

describe('the edge lines of each part', () => {
  beforeEach(() => resetAllStores());

  it.each(PARTS)('stand out on a black and on a light %s', (_name, element, params) => {
    useDesignerStore.setState({
      params: { ...DEFAULT_BIN_PARAMS, ...params },
      ui: {
        ...DEFAULT_UI_STATE,
        splitPieceMeshes: [
          {
            label: 'A1',
            col: 1,
            row: 1,
            widthUnits: 4,
            depthUnits: 3,
            offsetX: 0,
            offsetY: 0,
            builtFrom: DEFAULT_BIN_PARAMS,
            mesh: tri,
          },
        ],
      },
      generation: {
        ...DEFAULT_GENERATION_STATE,
        status: 'complete',
        mesh: {
          ...tri,
          error: null,
          timingMs: 1,
          lidMesh: part,
          stackPlateMesh: part,
          detachableFeetMesh: part,
          slideTrayMesh: { ...part, restX: 0, restY: 0, restZ: 21 },
          knifeRestMesh: part,
          slantSupportMesh: part,
        },
      },
    });
    const edgeColor = (color: string) =>
      render(element(color)).container.querySelector('lineBasicMaterial')?.getAttribute('color');
    expect(edgeColor('#1f2937')).toBe('#6b7484');
    expect(edgeColor('#cccccc')).toBe('#000000');
  });
});
