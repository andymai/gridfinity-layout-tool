import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { render } from '@testing-library/react';
import * as THREE from 'three';
import { resetAllStores } from '@/test/testUtils';
import { BinOverhangExtensions } from './BinOverhangExtensions';
import { useLayoutStore } from '@/core/store';
import { registerLinkedSlantResolver } from '@/shared/utils/linkedDesignFacts';
import { createDefaultLayout } from '@/core/constants';
import { createTestBin } from '@/test/testUtils';
import { designId, gridUnits, heightUnits, mm } from '@/core/types';
import type { Bin, BinId, StoredBaseplateParams } from '@/core/types';
import type { BinRenderData } from '@/shared/hooks/useExplodedLayerView';
import type { DesignGeometryEntry } from '../LinkedBinMeshes/useDesignGeometries';
import { resetCustomBinsCache } from '@/features/bin-designer/hooks/useCustomBins';
import { upsertRegistryEntry } from '@/features/bin-designer/store/customBinRegistry';

function setup(padding: Partial<StoredBaseplateParams> = {}) {
  useLayoutStore.setState({
    layout: {
      ...createDefaultLayout(),
      gridUnitMm: mm(42),
      baseplateParams: {
        magnetHoles: false,
        magnetDiameter: mm(6),
        magnetDepth: mm(2),
        paddingLeft: mm(0),
        paddingRight: mm(0),
        paddingFront: mm(0),
        paddingBack: mm(0),
        ...padding,
      },
    },
  });
}

function renderData(bin: Bin): BinRenderData {
  return {
    bin,
    x: bin.x,
    y: bin.y,
    z: 0,
    height: 2,
    clearanceHeight: 0,
    color: '#abc',
    opacity: 1,
  };
}

const edgeBin = (o: Partial<Bin> = {}) =>
  createTestBin({
    x: gridUnits(0),
    y: gridUnits(0),
    width: gridUnits(1),
    depth: gridUnits(1),
    ...o,
  });

describe('BinOverhangExtensions', () => {
  afterEach(() => registerLinkedSlantResolver(null));

  beforeEach(() => {
    resetAllStores();
    localStorage.clear();
    resetCustomBinsCache();
    setup({ paddingLeft: mm(21) });
  });

  it('renders nothing when no bin extends', () => {
    const { container } = render(
      <BinOverhangExtensions
        bins={[renderData(edgeBin({ extendToMargin: false }))]}
        drawerWidth={5}
        drawerDepth={4}
        designGeometries={new Map()}
      />
    );
    expect(container.querySelectorAll('mesh')).toHaveLength(0);
  });

  it('renders a strip mesh for an extended edge bin', () => {
    const { container } = render(
      <BinOverhangExtensions
        bins={[renderData(edgeBin({ extendToMargin: true }))]}
        drawerWidth={5}
        drawerDepth={4}
        designGeometries={new Map()}
      />
    );
    expect(container.querySelectorAll('mesh').length).toBeGreaterThanOrEqual(1);
  });

  it('renders nothing for an extended bin linked to an imported mesh', () => {
    const design = designId('mesh');
    upsertRegistryEntry({
      id: design,
      name: 'mesh',
      width: 1,
      depth: 1,
      height: 3,
      kind: 'importedMesh',
      updatedAt: '2026-10-07T00:00:00.000Z',
    });
    const { container } = render(
      <BinOverhangExtensions
        bins={[renderData(edgeBin({ extendToMargin: true, linkedDesignId: design }))]}
        drawerWidth={5}
        drawerDepth={4}
        designGeometries={new Map()}
      />
    );
    expect(container.querySelectorAll('mesh')).toHaveLength(0);
  });

  it('renders two strips for a corner bin', () => {
    setup({ paddingLeft: mm(21), paddingFront: mm(42) });
    const { container } = render(
      <BinOverhangExtensions
        bins={[renderData(edgeBin({ extendToMargin: true }))]}
        drawerWidth={5}
        drawerDepth={4}
        designGeometries={new Map()}
      />
    );
    expect(container.querySelectorAll('mesh')).toHaveLength(2);
  });

  it("hangs a linked bin's strip from its design's body, not the floor", () => {
    const bin = edgeBin({ extendToMargin: true, linkedDesignId: designId('d1') });
    const geometries = new Map<BinId, DesignGeometryEntry>([
      [
        bin.id,
        { sig: 'd1:t1', geometry: new THREE.BufferGeometry(), width: 1, depth: 1, bodyBaseMm: 4.2 },
      ],
    ]);
    const { container } = render(
      <BinOverhangExtensions
        bins={[renderData(bin)]}
        drawerWidth={5}
        drawerDepth={4}
        designGeometries={geometries}
      />
    );
    const center = container.querySelector('mesh')?.getAttribute('position')?.split(',');
    expect(Number(center?.[2])).toBeCloseTo((4.2 / 42 + 2) / 2, 5);
  });

  it("takes the strip up to the top of its design's collar, and only beside its mesh", () => {
    registerLinkedSlantResolver(() => ({ extraWallMm: 10.5 }));
    const bin = edgeBin({ extendToMargin: true, linkedDesignId: designId('d1') });
    const entry: DesignGeometryEntry = {
      sig: 'd1:t1',
      geometry: new THREE.BufferGeometry(),
      width: 1,
      depth: 1,
      bodyBaseMm: 0,
    };
    const centerZ = (geometries: Map<BinId, DesignGeometryEntry>): number => {
      const { container } = render(
        <BinOverhangExtensions
          bins={[renderData(bin)]}
          drawerWidth={5}
          drawerDepth={4}
          designGeometries={geometries}
        />
      );
      return Number(container.querySelector('mesh')?.getAttribute('position')?.split(',')[2]);
    };
    expect(centerZ(new Map([[bin.id, entry]]))).toBeCloseTo((2 + 0.25) / 2, 5);
    expect(centerZ(new Map())).toBeCloseTo(1, 5);
  });

  it('draws a wall that leans past a drawer edge with no padding', () => {
    setup();
    const { container } = render(
      <BinOverhangExtensions
        bins={[
          renderData(
            edgeBin({
              y: gridUnits(1),
              height: heightUnits(6),
              extendToMargin: true,
              marginTaper: { enabled: true, profile: 'draft', bandHeight: 0, angleDeg: 3 },
            })
          ),
        ]}
        drawerWidth={5}
        drawerDepth={4}
        designGeometries={new Map()}
      />
    );
    expect(container.querySelectorAll('mesh')).toHaveLength(1);
  });
});
