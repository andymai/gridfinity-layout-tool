// @vitest-environment node
import { readFileSync } from 'fs';
import { join } from 'path';
import { beforeAll, describe, expect, it } from 'vitest';
import type { ManifoldToplevel } from 'manifold-3d';
import { err, unwrap } from '@/core/result';
import { importMeshFromStl } from '@/features/generation/worker/generators/meshImport';
import { buildSTLBuffer } from '@/shared/generation/export';
import type { MeshAsset, MeshAssetRef, MeshOutlinePoint } from '@/shared/generation/meshAsset';
import { EDIT_FIT_MM } from '@/shared/outlineCleanup';
import { cutoutOutlineRing, meshOutlineRings } from '@/shared/utils/cutoutOutline';
import { pathCutoutOutline } from '@/shared/utils/pathCutoutOutline';
import { MAX_PATH_POINTS, type Cutout } from '@/features/bin-designer/types';
import { meshAsPathCutout } from './meshOutlinePath';
import { meshOutlineBlock } from './meshOutlineBlock';
import { pointInPolygon, polygonArea } from '@/shared/utils/polygon';

type Pt = { readonly x: number; readonly y: number };

/** A chisel seen from above: a straight blade, a tapered neck, a ferrule and a swelling handle. */
function halfWidth(x: number): number {
  if (x <= 70) return 7;
  if (x <= 95) return 7 - (4 * (x - 70)) / 25;
  if (x <= 110) return 6;
  return 9 + 3 * Math.sin((Math.PI * (x - 110)) / 110);
}

function chiselRing(step = 0.25): MeshOutlinePoint[] {
  const top: MeshOutlinePoint[] = [];
  const bottom: MeshOutlinePoint[] = [];
  for (let x = 0; x <= 220 + 1e-9; x += step) {
    top.push({ x, y: 12 + halfWidth(x) });
    bottom.push({ x, y: 12 - halfWidth(x) });
  }
  return [...bottom, ...top.reverse()];
}

function chiselAsset(): MeshAsset {
  return {
    name: 'chisel',
    data: '',
    triangleCount: 0,
    sizeMm: { x: 220, y: 24, z: 15 },
    outlines: [chiselRing()],
  };
}

function imprint(asset: MeshAsset, rotation: number): Cutout {
  return {
    id: 'imprint-1',
    shape: 'mesh',
    meshId: 'mesh-1',
    x: 10,
    y: 20,
    width: asset.sizeMm.x,
    depth: asset.sizeMm.y,
    cutDepth: 16,
    rotation,
    cornerRadius: 0,
    label: 'Chisel',
    groupId: null,
    parentGroups: ['tools'],
    zIndex: 3,
    clearance: 0.4,
    chamferWidth: 0.8,
  };
}

function distanceToRing(p: Pt, ring: readonly Pt[]): number {
  let best = Infinity;
  ring.forEach((a, i) => {
    const b = ring[(i + 1) % ring.length];
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / (dx * dx + dy * dy)));
    best = Math.min(best, Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy)));
  });
  return best;
}

const asPts = (ring: readonly (readonly [number, number])[]): Pt[] =>
  ring.map(([x, y]) => ({ x, y }));

/** The converted pocket as drawn, against the imprint's silhouette as drawn. */
function expectSameOutline(path: Cutout, mesh: Cutout, asset: MeshAsset): void {
  const drawn = asPts(cutoutOutlineRing(path) ?? []);
  const silhouette = asPts(meshOutlineRings(mesh, asset)[0]);
  // The fit holds the whole silhouette, so the tool still fits the pocket.
  for (const p of silhouette) {
    if (!pointInPolygon(p, drawn)) expect(distanceToRing(p, drawn)).toBeLessThan(0.01);
  }
  // And it strays outward by little more than the editing fit.
  for (const p of drawn) expect(distanceToRing(p, silhouette)).toBeLessThan(0.25);
  const perimeter = silhouette.reduce((sum, p, i) => {
    const q = silhouette[(i + 1) % silhouette.length];
    return sum + Math.hypot(q.x - p.x, q.y - p.y);
  }, 0);
  const grown = polygonArea(drawn) - polygonArea(silhouette);
  expect(grown).toBeGreaterThanOrEqual(0);
  expect(grown).toBeLessThan(perimeter * EDIT_FIT_MM);
}

describe('meshAsPathCutout', () => {
  it.each([0, 37])('turns the silhouette into a path pocket at %i degrees', (rotation) => {
    const asset = chiselAsset();
    const mesh = imprint(asset, rotation);
    const path = unwrap(meshAsPathCutout(mesh, asset));

    expect(path.shape).toBe('path');
    expect(path.meshId).toBeUndefined();
    expect(path).toMatchObject({
      id: mesh.id,
      rotation,
      cutDepth: mesh.cutDepth,
      clearance: mesh.clearance,
      chamferWidth: mesh.chamferWidth,
      label: mesh.label,
      groupId: null,
      parentGroups: mesh.parentGroups,
      zIndex: mesh.zIndex,
    });
    expect(path.path?.length).toBeLessThanOrEqual(MAX_PATH_POINTS);
    expect(pathCutoutOutline(path)).not.toBeNull();
    expectSameOutline(path, mesh, asset);
  });

  it('leaves every other shape alone', () => {
    const asset = chiselAsset();
    expect(meshAsPathCutout({ ...imprint(asset, 0), shape: 'rectangle' }, asset)).toEqual(
      err('notImprint')
    );
  });
});

describe('meshOutlineBlock', () => {
  it('waits for a mesh file that has not arrived', () => {
    const ref: MeshAssetRef = {
      name: 'chisel',
      hash: 'not-loaded',
      triangleCount: 12,
      sizeMm: { x: 220, y: 24, z: 15 },
      bytes: 100,
    };
    const mesh = imprint(chiselAsset(), 0);
    expect(meshOutlineBlock(ref)).toBe('pending');
    expect(meshAsPathCutout(mesh, ref)).toEqual(err('pending'));
  });

  it('refuses a silhouette in two parts, which one path cannot hold', () => {
    const square = (x0: number): MeshOutlinePoint[] => [
      { x: x0, y: 0 },
      { x: x0 + 10, y: 0 },
      { x: x0 + 10, y: 10 },
      { x: x0, y: 10 },
    ];
    const asset: MeshAsset = { ...chiselAsset(), outlines: [square(0), square(30)] };
    const mesh = imprint(asset, 0);
    expect(meshOutlineBlock(asset)).toBe('parts');
    expect(meshAsPathCutout(mesh, asset)).toEqual(err('parts'));
  });

  it('lets a whole silhouette through', () => {
    const asset = chiselAsset();
    expect(meshOutlineBlock(asset)).toBeNull();
  });
});

describe('meshAsPathCutout on an imported flat STL', () => {
  let module: ManifoldToplevel;
  beforeAll(async () => {
    const ManifoldModule = (await import('manifold-3d')).default;
    const wasmBinary = readFileSync(join(process.cwd(), 'node_modules/manifold-3d/manifold.wasm'));
    module = await ManifoldModule({ wasmBinary } as unknown as { locateFile: () => string });
    module.setup();
  });

  it('gives the outline that the importer read from the file', async () => {
    const section = new module.CrossSection([
      chiselRing(0.5).map((p): [number, number] => [p.x, p.y]),
    ]);
    const solid = section.extrude(15);
    const mesh = solid.getMesh();
    section.delete();
    solid.delete();
    const soup = new Float32Array(mesh.triVerts.length * 3);
    mesh.triVerts.forEach((vi, i) => {
      soup.set(mesh.vertProperties.subarray(vi * mesh.numProp, vi * mesh.numProp + 3), i * 3);
    });
    const stl = buildSTLBuffer(soup, new Float32Array(soup.length), 'chisel');
    const { asset } = unwrap(await importMeshFromStl(stl, 'chisel.stl', undefined, module));
    expect(asset.outlines).toHaveLength(1);

    const imported = imprint(asset, 15);
    const path = unwrap(meshAsPathCutout(imported, asset));
    expect(path.path?.length).toBeLessThanOrEqual(MAX_PATH_POINTS);
    expect(pathCutoutOutline(path)).not.toBeNull();
    expectSameOutline(path, imported, asset);
  });
});
