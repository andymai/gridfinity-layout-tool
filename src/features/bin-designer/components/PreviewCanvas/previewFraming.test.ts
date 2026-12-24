import { describe, it, expect } from 'vitest';
import { BoxGeometry, Euler, Group, Matrix4, Mesh, PerspectiveCamera, Vector3 } from 'three';
import { DEFAULT_BIN_PARAMS } from '@/features/bin-designer/constants';
import {
  DEFAULT_LID_HINGE_CONFIG,
  LID_FIT_CLEARANCE,
  lidWallBottomZ,
  resolveLidCavityExtraMm,
} from '@/features/bin-designer/types/lid';
import type { BinParams } from '@/features/bin-designer/types';
import type { ImportedMeshStructure, ItemEnvelope } from '@/shared/types/item';
import { lidHingePose } from '@/features/bin-designer/components/preview/LidMesh/lidAnchorZ';
import { planHingeLid } from '@/shared/utils/hingeLidPlan';
import {
  CAMERA_FOV,
  framingCenter,
  framingDistance,
} from '@/features/bin-designer/components/PreviewCanvas/previewCanvasCamera';
import {
  binFramingBox,
  itemFramingBox,
  previewFramingBox,
  shownFramingBox,
  shownSize,
} from '@/features/bin-designer/components/PreviewCanvas/previewFraming';

function bin(width: number, depth: number, height: number): BinParams {
  return { ...DEFAULT_BIN_PARAMS, width, depth, height };
}

function withLid(params: BinParams, attachment: BinParams['lid']['attachment']): BinParams {
  return {
    ...params,
    lid: {
      ...params.lid,
      enabled: true,
      attachment,
      hinge: { ...DEFAULT_LID_HINGE_CONFIG, side: 'back' },
    },
  };
}

function lidCornersAt(params: BinParams, angleDeg: number): Vector3[] {
  const pose = lidHingePose(params, angleDeg);
  if (!pose) throw new Error('expected a hinged lid');
  const halfW = (params.width * params.gridUnitMm - 2 * LID_FIT_CLEARANCE) / 2;
  const halfD = (params.depth * params.gridUnitMm - 2 * LID_FIT_CLEARANCE) / 2;
  const bottom = lidWallBottomZ(
    params.heightUnitMm,
    LID_FIT_CLEARANCE,
    resolveLidCavityExtraMm(params)
  );
  const matrix = new Matrix4()
    .makeTranslation(...pose.pivot)
    .multiply(new Matrix4().makeRotationFromEuler(new Euler(...pose.rotation)))
    .multiply(new Matrix4().makeTranslation(...pose.inner));
  const corners: Vector3[] = [];
  for (const x of [-halfW, halfW])
    for (const y of [-halfD, halfD])
      for (const z of [bottom, 0]) corners.push(new Vector3(x, y, z).applyMatrix4(matrix));
  return corners;
}

describe('previewFramingBox', () => {
  it('frames a design without a hinged lid on the bin alone', () => {
    const plain = bin(2, 2, 3);
    for (const params of [plain, withLid(plain, 'clickRails')]) {
      expect(planHingeLid(params).geometry).toBeNull();
      expect(previewFramingBox(params)).toEqual(binFramingBox(2, 2, 3, 42, 7));
    }
  });

  it('keeps a hinged lid at its stop angle in view', () => {
    for (const [w, d, h] of [
      [2, 2, 3],
      [2, 4, 3],
    ] as const) {
      const params = withLid(bin(w, d, h), 'hinge');
      const geometry = planHingeLid(params).geometry;
      if (!geometry) throw new Error('expected a hinge plan');

      const box = previewFramingBox(params);
      const distance = framingDistance(box, CAMERA_FOV);
      const target = framingCenter(box);
      const camera = new PerspectiveCamera(CAMERA_FOV, 1, 1, 10000);
      camera.position
        .copy(new Vector3(0.6, -0.6, 0.5).normalize().multiplyScalar(distance))
        .add(target);
      camera.up.set(0, 0, 1);
      camera.lookAt(target);
      camera.updateMatrixWorld();
      camera.updateProjectionMatrix();

      for (const corner of lidCornersAt(params, geometry.stopAngleDeg)) {
        expect(Math.abs(corner.project(camera).y)).toBeLessThanOrEqual(1);
      }
    }
  });
});

describe('shownFramingBox', () => {
  const onScreen = (width: number, top: number): Group => {
    const mesh = new Mesh(new BoxGeometry(width, 84, top));
    mesh.position.z = top / 2;
    mesh.updateMatrixWorld();
    return new Group().add(mesh);
  };

  it('has room for a bin at its new size while the old one still shows', () => {
    const box = shownFramingBox(onScreen(84, 25), binFramingBox(8, 2, 3, 42, 7));
    expect(box.min.toArray()).toEqual([-168, -42, 0]);
    expect(box.max.toArray()).toEqual([168, 42, 25]);
  });

  it('takes an imported model for what it is', () => {
    const box = shownFramingBox(onScreen(84, 21), null);
    expect(box.max.toArray()).toEqual([42, 42, 21]);
  });

  it('has room for a lid above the bin', () => {
    const box = shownFramingBox(onScreen(84, 90), binFramingBox(2, 2, 3, 42, 7));
    expect(box.max.toArray()).toEqual([42, 42, 90]);
  });
});

describe('shownSize', () => {
  const envelope = { width: 2, depth: 1, gridUnitMm: 40, heightUnitMm: 5 } as ItemEnvelope;
  const structure = { kind: 'importedMesh', heightUnits: 4 } as ImportedMeshStructure;

  it('takes an imported model for what it is, and not for the bin before it', () => {
    expect(shownSize(bin(3, 3, 20), envelope, structure)).toEqual({
      width: 2,
      depth: 1,
      height: 4,
      gridUnitMm: 40,
      gridUnitMmY: 40,
      heightUnitMm: 5,
    });
  });

  it('takes a bin from its params', () => {
    expect(shownSize(bin(3, 2, 20), null, null)).toMatchObject({ width: 3, depth: 2, height: 20 });
  });
});

describe('itemFramingBox', () => {
  const envelope = { width: 2, depth: 2, gridUnitMm: 42, heightUnitMm: 7 } as ItemEnvelope;
  const structure = { kind: 'importedMesh', heightUnits: 143 } as ImportedMeshStructure;

  it('frames a tall imported model at its own height, not that of the bin before it', () => {
    const before = withLid(bin(3, 3, 3), 'hinge');
    expect(itemFramingBox(before, envelope, structure)).toEqual({
      min: [-42, -42, 0],
      max: [42, 42, 1001],
    });
  });

  it('frames a bin as before, hinged lid included', () => {
    const params = withLid(bin(3, 3, 3), 'hinge');
    expect(itemFramingBox(params, null, null)).toEqual(previewFramingBox(params));
  });
});
