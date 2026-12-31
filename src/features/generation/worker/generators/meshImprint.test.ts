// @vitest-environment node
/**
 * Real-WASM tests for mesh imprint subtraction: occt builds the bin, the raw
 * manifold module (fs-instantiated) carves the imported pockets.
 */

import { describe, it, expect, beforeAll } from 'vitest';
import type { Manifold, ManifoldToplevel } from 'manifold-3d';
import { initBrepjs, getGenerateBin } from './__kernel-tests__/wasmInit';
import { buildParams } from './__kernel-tests__/scenarioTypes';
import { setManifoldModuleForTests } from '../manifoldRuntime';
import { prepareMeshImprints, hasMeshImprints, clearMeshImprintCache } from './meshImprint';
import { importMeshFromStl } from './meshImport';
import { buildSTLBuffer } from '@/shared/generation/export';
import type { MeshAsset, MeshAssetEntry, MeshAssetRef } from '@/shared/generation/meshAsset';
import { encodeMeshFile } from '@/shared/generation/meshFile';
import { sha256Hex } from '@/shared/generation/sha256';
import type { BinParams, Cutout } from '@/shared/types/bin';
import { DEFAULT_BIN_PARAMS } from '@/shared/constants/bin';
import { GRIDFINITY_SPEC } from '@/shared/printSettings/gridfinityGeometry';
import { isOk, unwrap } from '@/core/result';
import { __clearMeshFilesForTests, receiveMeshFile } from '../meshFiles';
import { SOCKET_HEIGHT } from './generatorConstants';
import { deriveDimensions } from './pipeline/context';
import { CUTOUT_COLOR_TAG_BASE } from '@/shared/generation/cutoutColorUnits';

let module: ManifoldToplevel;
let toolAsset: MeshAsset;

/** Triangle soup for an axis-aligned box with outward CCW winding. */
function boxSoup(w: number, d: number, h: number): Float32Array {
  const c = [
    [0, 0, 0],
    [w, 0, 0],
    [w, d, 0],
    [0, d, 0],
    [0, 0, h],
    [w, 0, h],
    [w, d, h],
    [0, d, h],
  ];
  const faces = [
    [0, 2, 1],
    [0, 3, 2],
    [4, 5, 6],
    [4, 6, 7],
    [0, 1, 5],
    [0, 5, 4],
    [2, 3, 7],
    [2, 7, 6],
    [0, 4, 7],
    [0, 7, 3],
    [1, 2, 6],
    [1, 6, 5],
  ];
  const soup = new Float32Array(faces.length * 9);
  faces.forEach((face, f) => {
    face.forEach((vi, v) => soup.set(c[vi], f * 9 + v * 3));
  });
  return soup;
}

beforeAll(async () => {
  await initBrepjs();
  const ManifoldModule = (await import('manifold-3d')).default;
  const { readFileSync } = await import('fs');
  const { join } = await import('path');
  const wasmBinary = readFileSync(join(process.cwd(), 'node_modules/manifold-3d/manifold.wasm'));
  module = await ManifoldModule({ wasmBinary } as unknown as { locateFile: () => string });
  module.setup();
  setManifoldModuleForTests(module);

  const imported = await importMeshFromStl(
    buildSTLBuffer(boxSoup(20, 10, 5), new Float32Array(boxSoup(20, 10, 5).length), 'tool'),
    'tool.stl',
    undefined,
    module
  );
  if (!isOk(imported)) throw new Error(`fixture import failed: ${imported.error.message}`);
  toolAsset = imported.value.asset;
}, 120_000);

function meshCutout(overrides: Partial<Cutout> = {}): Cutout {
  return {
    id: 'mesh-1',
    shape: 'mesh',
    meshId: 'asset-1',
    x: 10,
    y: 10,
    width: toolAsset.sizeMm.x,
    depth: toolAsset.sizeMm.y,
    cutDepth: toolAsset.sizeMm.z,
    rotation: 0,
    cornerRadius: 0,
    label: '',
    groupId: null,
    ...overrides,
  };
}

function solidBinParams(cutouts: Cutout[], meshAssets?: Record<string, MeshAssetEntry>): BinParams {
  return buildParams({
    width: 2,
    depth: 2,
    height: 5,
    style: 'solid',
    base: { ...DEFAULT_BIN_PARAMS.base, solid: true },
    cutouts,
    meshAssets: meshAssets ?? { 'asset-1': toolAsset },
  });
}

/**
 * Deepest Z among triangle CENTROIDS inside the given world-XY rectangle.
 * Centroids (not vertices) because a large flat face tessellates with
 * vertices only at its corners, which can all fall outside an inset region.
 */
function minZInRegion(
  mesh: { vertices: Float32Array; indices: Uint32Array },
  region: { minX: number; maxX: number; minY: number; maxY: number },
  aboveZ = -Infinity
): number {
  const { vertices, indices } = mesh;
  let minZ = Infinity;
  for (let t = 0; t < indices.length; t += 3) {
    let cx = 0;
    let cy = 0;
    let cz = 0;
    for (let k = 0; k < 3; k++) {
      const v = indices[t + k];
      cx += vertices[v * 3] / 3;
      cy += vertices[v * 3 + 1] / 3;
      cz += vertices[v * 3 + 2] / 3;
    }
    if (
      cz > aboveZ &&
      cx > region.minX &&
      cx < region.maxX &&
      cy > region.minY &&
      cy < region.maxY
    ) {
      minZ = Math.min(minZ, cz);
    }
  }
  return minZ;
}

describe('mesh imprint open sides', () => {
  it('runs the imprint out through the wall it names, and keeps it for a tunnel', async () => {
    const open = solidBinParams([meshCutout({ openSides: [{ side: 'left' }] })]);
    const tunnel = solidBinParams([meshCutout({ openSides: [{ side: 'left', tunnel: true }] })]);
    const closed = solidBinParams([meshCutout()]);
    await prepareMeshImprints(open, module);
    const generate = getGenerateBin();
    const opened = generate(open, undefined, true);
    const tunnelled = generate(tunnel, undefined, true);
    const enclosed = generate(closed, undefined, true);

    const { innerW, innerD, wallHeight } = deriveDimensions(open, true);
    const solidTop = SOCKET_HEIGHT + wallHeight - GRIDFINITY_SPEC.LIP_SMALL_TAPER;
    const wall = {
      minX: -innerW / 2 - DEFAULT_BIN_PARAMS.wallThickness,
      maxX: -innerW / 2 + 10 - 1,
      minY: -innerD / 2 + 10 + 2,
      maxY: -innerD / 2 + 10 + toolAsset.sizeMm.y - 2,
    };
    expect(minZInRegion(enclosed, wall, SOCKET_HEIGHT + 1)).toBeGreaterThan(solidTop - 0.5);
    const floor = solidTop - toolAsset.sizeMm.z;
    expect(minZInRegion(opened, wall, SOCKET_HEIGHT + 1)).toBeLessThan(floor + 0.5);
    expect(minZInRegion(tunnelled, wall, SOCKET_HEIGHT + 1)).toBeLessThan(floor + 0.5);
    const rim = { ...wall, maxX: -innerW / 2 - 0.2 };
    const topOf = (mesh: { vertices: Float32Array; indices: Uint32Array }): number => {
      let maxZ = -Infinity;
      for (let t = 0; t < mesh.indices.length; t += 3) {
        let cx = 0;
        let cy = 0;
        let cz = 0;
        for (let k = 0; k < 3; k++) {
          const v = mesh.indices[t + k];
          cx += mesh.vertices[v * 3] / 3;
          cy += mesh.vertices[v * 3 + 1] / 3;
          cz += mesh.vertices[v * 3 + 2] / 3;
        }
        if (cx > rim.minX && cx < rim.maxX && cy > rim.minY && cy < rim.maxY)
          maxZ = Math.max(maxZ, cz);
      }
      return maxZ;
    };
    expect(topOf(tunnelled)).toBeGreaterThan(solidTop - 0.5);
    expect(topOf(opened)).toBeLessThan(solidTop - 0.5);
  }, 120_000);
});

describe('mesh imprint generation (occt + manifold)', () => {
  it('carves a contoured pocket into a solid bin end-to-end', async () => {
    const params = solidBinParams([meshCutout()]);
    expect(hasMeshImprints(params)).toBe(true);
    await prepareMeshImprints(params, module);

    const generate = getGenerateBin();
    const plain = generate(solidBinParams([]), undefined, true);
    const imprinted = generate(params, undefined, true);

    expect(imprinted.triangleCount).toBeGreaterThan(0);
    expect(Array.from(imprinted.vertices).every(Number.isFinite)).toBe(true);
    expect(Array.from(imprinted.normals).every(Number.isFinite)).toBe(true);
    expect(imprinted.indices.length % 3).toBe(0);
    // The pocket adds wall + floor geometry the plain bin doesn't have.
    expect(imprinted.triangleCount).not.toBe(plain.triangleCount);

    // Pocket floor: inside the footprint the surface drops by cutDepth from
    // the solid top. Solid bin: interior top = SOCKET_HEIGHT + wallHeight.
    const { innerW, innerD, wallHeight } = deriveDimensions(params, true);
    const solidTop = SOCKET_HEIGHT + wallHeight - GRIDFINITY_SPEC.LIP_SMALL_TAPER;
    const region = {
      minX: -innerW / 2 + 10 + 4,
      maxX: -innerW / 2 + 10 + toolAsset.sizeMm.x - 4,
      minY: -innerD / 2 + 10 + 3,
      maxY: -innerD / 2 + 10 + toolAsset.sizeMm.y - 3,
    };
    const pocketFloor = minZInRegion(imprinted, region);
    expect(pocketFloor).toBeLessThan(solidTop - toolAsset.sizeMm.z + 0.5);

    // The result is still a closed manifold (slicers accept it).
    const check = new module.Mesh({
      numProp: 3,
      vertProperties: imprinted.vertices,
      triVerts: imprinted.indices,
    });
    check.merge();
    const solidCheck = new module.Manifold(check);
    expect(solidCheck.numTri()).toBeGreaterThan(0);
    solidCheck.delete();
  }, 120_000);

  it('applies XY clearance to the pocket opening', async () => {
    const tight = solidBinParams([meshCutout()]);
    const loose = solidBinParams([meshCutout({ clearance: 1.5 })]);
    await prepareMeshImprints(tight, module);
    const generate = getGenerateBin();

    const tightMesh = generate(tight, undefined, true);
    const looseMesh = generate(loose, undefined, true);

    const { innerD, wallHeight } = deriveDimensions(tight, true);
    const solidTop = SOCKET_HEIGHT + wallHeight - GRIDFINITY_SPEC.LIP_SMALL_TAPER;
    // Compare pocket FLOOR extents (vertices sit on the floor plane at
    // zBottom; a box pocket has no intermediate-z wall vertices), along the
    // cutout's Y midline: the loose floor reaches `clearance` further out.
    const yMid = -innerD / 2 + 10 + toolAsset.sizeMm.y / 2;
    const zFloor = solidTop - toolAsset.sizeMm.z;
    const pocketMaxX = (mesh: { vertices: Float32Array }): number => {
      let maxX = -Infinity;
      for (let i = 0; i < mesh.vertices.length; i += 3) {
        const z = mesh.vertices[i + 2];
        const y = mesh.vertices[i + 1];
        if (Math.abs(z - zFloor) < 0.3 && Math.abs(y - yMid) < toolAsset.sizeMm.y / 2 + 2) {
          maxX = Math.max(maxX, mesh.vertices[i]);
        }
      }
      return maxX;
    };
    const tightMax = pocketMaxX(tightMesh);
    const looseMax = pocketMaxX(looseMesh);
    expect(Number.isFinite(tightMax)).toBe(true);
    expect(looseMax).toBeGreaterThan(tightMax + 1.0);
    expect(looseMax).toBeLessThan(tightMax + 2.0);
  }, 120_000);

  it('rotates the imprint clockwise, matching the editor footprint', async () => {
    // An L-shaped tool: full bottom bar [0..20]x[0..10] plus a leg
    // [0..10]x[10..20], leaving the TOP-RIGHT quadrant of the 20x20 footprint
    // empty. Stored rotation is clockwise-positive (MeshFootprintMesh renders
    // at -rotation), so a 90° turn must swing the empty quadrant to the
    // BOTTOM-right; a CCW cut parks it top-left — a mirrored pocket.
    const bar = module.Manifold.cube([20, 10, 5], false);
    const leg = module.Manifold.cube([10, 10, 5], false).translate([0, 10, 0]);
    const lTool = module.Manifold.union([bar, leg]);
    bar.delete();
    leg.delete();
    const gm = lTool.getMesh();
    lTool.delete();
    const soup = new Float32Array(gm.triVerts.length * 3);
    for (let i = 0; i < gm.triVerts.length; i++) {
      const v = gm.triVerts[i];
      soup[i * 3] = gm.vertProperties[v * gm.numProp];
      soup[i * 3 + 1] = gm.vertProperties[v * gm.numProp + 1];
      soup[i * 3 + 2] = gm.vertProperties[v * gm.numProp + 2];
    }
    const importedL = await importMeshFromStl(
      buildSTLBuffer(soup, new Float32Array(soup.length), 'l-tool'),
      'l-tool.stl',
      undefined,
      module
    );
    if (!isOk(importedL)) throw new Error(`l-tool import failed: ${importedL.error.message}`);
    const lAsset = importedL.value.asset;

    const cutout = meshCutout({
      meshId: 'l-tool',
      width: lAsset.sizeMm.x,
      depth: lAsset.sizeMm.y,
      cutDepth: lAsset.sizeMm.z,
      rotation: 90,
    });
    const params = solidBinParams([cutout], { 'l-tool': lAsset });
    clearMeshImprintCache();
    await prepareMeshImprints(params, module);
    const imprinted = getGenerateBin()(params, undefined, true);

    const { innerW, innerD, wallHeight } = deriveDimensions(params, true);
    const solidTop = SOCKET_HEIGHT + wallHeight - GRIDFINITY_SPEC.LIP_SMALL_TAPER;
    const cx = -innerW / 2 + 10 + lAsset.sizeMm.x / 2;
    const cy = -innerD / 2 + 10 + lAsset.sizeMm.y / 2;
    // Only the top surface: the window also covers the underside, and where
    // a bottom triangle's centroid lands depends on how the export meshes
    // the feet and floor. The pocket is 5 deep, so 10 below the top keeps it.
    const probe = (dx: number, dy: number): number =>
      minZInRegion(
        imprinted,
        {
          minX: cx + dx - 2.5,
          maxX: cx + dx + 2.5,
          minY: cy + dy - 2.5,
          maxY: cy + dy + 2.5,
        },
        solidTop - 10
      );

    // The bottom-left quadrant lands top-left under a clockwise turn: carved.
    // `lessThan` cannot pass vacuously — an empty probe reads Infinity.
    expect(probe(-5, 5)).toBeLessThan(solidTop - 4);
    // The empty quadrant lands bottom-right: the surface there stays solid.
    // Infinity (no centroids sampled) is itself a pass: an untouched top face
    // tessellates as a few large triangles, while a wrong-direction pocket
    // fills the window with sub-threshold centroids — the reverted-fix run
    // fails exactly here.
    expect(probe(5, -5)).toBeGreaterThan(solidTop - 0.3);
  }, 120_000);

  it('preserves relief below the shoulder instead of flattening to the silhouette', async () => {
    // A tool whose 3D form differs from its silhouette: a wide top slab
    // (20×10×3) on a narrow base (10×10×2). The projected silhouette is the
    // full 20×10, so the old full-depth silhouette prism carved a flat-floored
    // box. Wide-top/narrow-base has no undercut and no roofed recess, so the
    // contoured pocket stays a single connected solid.
    const base = module.Manifold.cube([10, 10, 2], false).translate([5, 0, 0]);
    const top = module.Manifold.cube([20, 10, 3], false).translate([0, 0, 2]);
    const stepped = module.Manifold.union([base, top]);
    base.delete();
    top.delete();
    const gm = stepped.getMesh();
    stepped.delete();
    const soup = new Float32Array(gm.triVerts.length * 3);
    for (let i = 0; i < gm.triVerts.length; i++) {
      const v = gm.triVerts[i];
      soup[i * 3] = gm.vertProperties[v * gm.numProp];
      soup[i * 3 + 1] = gm.vertProperties[v * gm.numProp + 1];
      soup[i * 3 + 2] = gm.vertProperties[v * gm.numProp + 2];
    }
    const importedStepped = await importMeshFromStl(
      buildSTLBuffer(soup, new Float32Array(soup.length), 'stepped'),
      'stepped.stl',
      undefined,
      module
    );
    if (!isOk(importedStepped)) {
      throw new Error(`stepped import failed: ${importedStepped.error.message}`);
    }
    const stepAsset = importedStepped.value.asset;

    // Nonzero clearance is the exact case the old prism flattened.
    const cutout = meshCutout({
      meshId: 'stepped',
      clearance: 0.5,
      width: stepAsset.sizeMm.x,
      depth: stepAsset.sizeMm.y,
      cutDepth: stepAsset.sizeMm.z,
    });
    const params = solidBinParams([cutout], { stepped: stepAsset });
    clearMeshImprintCache();
    await prepareMeshImprints(params, module);
    const imprinted = getGenerateBin()(params, undefined, true);

    // A single connected solid — never a floating island.
    const check = new module.Mesh({
      numProp: 3,
      vertProperties: imprinted.vertices,
      triVerts: imprinted.indices,
    });
    check.merge();
    const solid = new module.Manifold(check);
    const comps = solid.decompose();
    const componentCount = comps.length;
    comps.forEach((c) => c.delete());
    solid.delete();
    expect(componentCount).toBe(1);

    const { innerW, innerD, wallHeight } = deriveDimensions(params, true);
    const ox = -innerW / 2 + 10;
    const oy = -innerD / 2 + 10;
    const sx = stepAsset.sizeMm.x;
    const sy = stepAsset.sizeMm.y;
    // Center is covered by base + top → deepest pocket floor.
    const center = {
      minX: ox + sx / 2 - 2,
      maxX: ox + sx / 2 + 2,
      minY: oy + sy / 2 - 2,
      maxY: oy + sy / 2 + 2,
    };
    // The x≈0 edge is covered by the top slab only → floor ~2mm shallower.
    const edge = { minX: ox + 0.5, maxX: ox + 3.5, minY: oy + sy / 2 - 2, maxY: oy + sy / 2 + 2 };
    // Measure the POCKET floor, ignoring the bin's exterior bottom face: a socket
    // corner triangle can fan a centroid into the probe window down at the base,
    // and the deepest-centroid probe would read that instead of the shelf.
    const aboveZ = (SOCKET_HEIGHT + wallHeight) / 2;
    const centerFloor = minZInRegion(imprinted, center, aboveZ);
    const edgeFloor = minZInRegion(imprinted, edge, aboveZ);
    expect(Number.isFinite(centerFloor)).toBe(true);
    expect(Number.isFinite(edgeFloor)).toBe(true);
    // Relief preserved: the edge floor sits ~2mm above the center floor. The
    // old full-depth prism made both equal (a flat silhouette pocket).
    expect(edgeFloor - centerFloor).toBeGreaterThan(1.0);
  }, 120_000);

  it('imprints an enclosed top recess as a single solid (no floating island)', async () => {
    // A cup: a box with a deep recess in its top face. A raw contour subtract
    // would leave the recess as bin material surrounded by cavity — a floating
    // island. Filling above the shoulder flattens the trapped recess instead.
    const box = module.Manifold.cube([20, 20, 10], false);
    const well = module.Manifold.cube([12, 12, 7], false).translate([4, 4, 4]);
    const cup = box.subtract(well);
    box.delete();
    well.delete();
    const gm = cup.getMesh();
    cup.delete();
    const soup = new Float32Array(gm.triVerts.length * 3);
    for (let i = 0; i < gm.triVerts.length; i++) {
      const v = gm.triVerts[i];
      soup[i * 3] = gm.vertProperties[v * gm.numProp];
      soup[i * 3 + 1] = gm.vertProperties[v * gm.numProp + 1];
      soup[i * 3 + 2] = gm.vertProperties[v * gm.numProp + 2];
    }
    const importedCup = await importMeshFromStl(
      buildSTLBuffer(soup, new Float32Array(soup.length), 'cup'),
      'cup.stl',
      undefined,
      module
    );
    if (!isOk(importedCup)) throw new Error(`cup import failed: ${importedCup.error.message}`);
    const cupAsset = importedCup.value.asset;

    const params = solidBinParams(
      [
        meshCutout({
          meshId: 'cup',
          clearance: 0.5,
          width: cupAsset.sizeMm.x,
          depth: cupAsset.sizeMm.y,
          cutDepth: cupAsset.sizeMm.z,
        }),
      ],
      { cup: cupAsset }
    );
    clearMeshImprintCache();
    await prepareMeshImprints(params, module);
    const imprinted = getGenerateBin()(params, undefined, true);

    const check = new module.Mesh({
      numProp: 3,
      vertProperties: imprinted.vertices,
      triVerts: imprinted.indices,
    });
    check.merge();
    const solid = new module.Manifold(check);
    const comps = solid.decompose();
    const componentCount = comps.length;
    comps.forEach((c) => c.delete());
    solid.delete();
    expect(componentCount).toBe(1);
    expect(Array.from(imprinted.vertices).every(Number.isFinite)).toBe(true);
  }, 120_000);

  it('cuts the same pocket from a ref as from the inline asset it was stored from', async () => {
    const file = unwrap(encodeMeshFile(toolAsset));
    const ref: MeshAssetRef = {
      name: toolAsset.name,
      hash: await sha256Hex(file),
      triangleCount: toolAsset.triangleCount,
      sizeMm: toolAsset.sizeMm,
      bytes: file.byteLength,
    };
    receiveMeshFile(ref.hash, file);
    try {
      const fromRefParams = solidBinParams([meshCutout()], { 'asset-1': ref });
      const inlineParams = solidBinParams([meshCutout()]);
      await prepareMeshImprints(fromRefParams, module);
      await prepareMeshImprints(inlineParams, module);
      const generate = getGenerateBin();

      const fromRef = generate(fromRefParams, undefined, true);
      const fromInline = generate(inlineParams, undefined, true);

      expect(fromRef.triangleCount).toBe(fromInline.triangleCount);
      expect(Array.from(fromRef.vertices)).toEqual(Array.from(fromInline.vertices));
    } finally {
      __clearMeshFilesForTests();
    }
  }, 120_000);

  it('leaves the pocket of a ref whose file has not arrived uncut', async () => {
    const pending: MeshAssetRef = {
      name: toolAsset.name,
      hash: 'e'.repeat(64),
      triangleCount: toolAsset.triangleCount,
      sizeMm: toolAsset.sizeMm,
      bytes: 1,
    };
    const params = solidBinParams([meshCutout()], { 'asset-1': pending });
    expect(hasMeshImprints(params)).toBe(true);
    await prepareMeshImprints(params, module);
    const generate = getGenerateBin();

    const withPending = generate(params, undefined, true);
    const plain = generate(solidBinParams([]), undefined, true);

    expect(withPending.triangleCount).toBe(plain.triangleCount);
  }, 120_000);

  it('skips hidden mesh cutouts', async () => {
    const params = solidBinParams([meshCutout({ hidden: true })]);
    expect(hasMeshImprints(params)).toBe(false);
    const generate = getGenerateBin();
    const withHidden = generate(params, undefined, true);
    const plain = generate(solidBinParams([]), undefined, true);
    expect(withHidden.triangleCount).toBe(plain.triangleCount);
  }, 120_000);

  it('falls back to a flat outline pocket when the asset is corrupt', async () => {
    clearMeshImprintCache();
    const corrupt: MeshAsset = { ...toolAsset, data: 'bm90IGEgbWVzaA==' };
    const params = solidBinParams([meshCutout()], { 'asset-1': corrupt });
    await prepareMeshImprints(params, module);
    const generate = getGenerateBin();

    const imprinted = generate(params, undefined, true);
    const plain = generate(solidBinParams([]), undefined, true);
    // Still cuts a (flat) pocket from the silhouette outline.
    expect(imprinted.triangleCount).not.toBe(plain.triangleCount);

    // Restore the good asset for any later tests.
    clearMeshImprintCache();
    await prepareMeshImprints(solidBinParams([meshCutout()]), module);
  }, 120_000);

  it('tags tool-carved faces with the cutout color tag', async () => {
    const params = solidBinParams([meshCutout({ color: '#ef4444', colorScope: 'floorAndWalls' })]);
    await prepareMeshImprints(params, module);
    const imprinted = getGenerateBin()(params, undefined, true);

    const tags = new Set((imprinted.faceGroups ?? []).map((g) => g.tag));
    // First colorable unit → ordinal 0 → CUTOUT_COLOR_TAG_BASE.
    expect(tags.has(CUTOUT_COLOR_TAG_BASE)).toBe(true);
    // Tagged ranges must stay within bounds and 3-aligned.
    for (const g of imprinted.faceGroups ?? []) {
      expect(g.start % 3).toBe(0);
      expect(g.count % 3).toBe(0);
      expect(g.start + g.count).toBeLessThanOrEqual(imprinted.indices.length);
    }
  }, 120_000);

  it('expands parametric arrays into one pocket per instance', async () => {
    const arrayCutout = meshCutout({
      x: 5,
      y: 5,
      array: {
        mode: 'grid',
        cols: 2,
        rows: 1,
        pitchX: 30,
        pitchY: 20,
        count: 1,
        radius: 10,
        startAngle: 0,
        rotateToCenter: false,
      },
    });
    const params = solidBinParams([arrayCutout]);
    await prepareMeshImprints(params, module);
    const generate = getGenerateBin();
    const imprinted = generate(params, undefined, true);

    const { innerW, innerD, wallHeight } = deriveDimensions(params, true);
    const solidTop = SOCKET_HEIGHT + wallHeight - GRIDFINITY_SPEC.LIP_SMALL_TAPER;
    for (const instanceX of [5, 35]) {
      const region = {
        minX: -innerW / 2 + instanceX + 4,
        maxX: -innerW / 2 + instanceX + toolAsset.sizeMm.x - 4,
        minY: -innerD / 2 + 5 + 3,
        maxY: -innerD / 2 + 5 + toolAsset.sizeMm.y - 3,
      };
      expect(minZInRegion(imprinted, region)).toBeLessThan(solidTop - toolAsset.sizeMm.z + 0.5);
    }
  }, 120_000);
});

describe('mesh imprint of an undercut part', () => {
  let notched: MeshAsset;

  beforeAll(async () => {
    const block = module.Manifold.cube([24, 20, 8], false);
    const notch = module.Manifold.cube([12, 20, 2], false).translate([12, 0, 3]);
    const part = block.subtract(notch);
    block.delete();
    notch.delete();
    const gm = part.getMesh();
    part.delete();
    const soup = new Float32Array(gm.triVerts.length * 3);
    for (let i = 0; i < gm.triVerts.length; i++) {
      const v = gm.triVerts[i];
      soup[i * 3] = gm.vertProperties[v * gm.numProp];
      soup[i * 3 + 1] = gm.vertProperties[v * gm.numProp + 1];
      soup[i * 3 + 2] = gm.vertProperties[v * gm.numProp + 2];
    }
    const imported = await importMeshFromStl(
      buildSTLBuffer(soup, new Float32Array(soup.length), 'notched'),
      'notched.stl',
      undefined,
      module
    );
    if (!isOk(imported)) throw new Error(`notched import failed: ${imported.error.message}`);
    notched = imported.value.asset;
  }, 120_000);

  const notchedBin = (overrides: Partial<Cutout>): BinParams =>
    solidBinParams(
      [
        meshCutout({
          meshId: 'notched',
          width: notched.sizeMm.x,
          depth: notched.sizeMm.y,
          cutDepth: 8,
          ...overrides,
        }),
      ],
      { notched }
    );

  function solidOf(mesh: { vertices: Float32Array; indices: Uint32Array }): Manifold {
    const m = new module.Mesh({
      numProp: 3,
      vertProperties: mesh.vertices,
      triVerts: mesh.indices,
    });
    m.merge();
    return new module.Manifold(m);
  }

  it('lies with its notch in its side', () => {
    expect(notched.sizeMm.x).toBeCloseTo(24, 3);
    expect(notched.sizeMm.y).toBeCloseTo(20, 3);
    expect(notched.sizeMm.z).toBeCloseTo(8, 3);
  });

  it('opens an undercut part from above', async () => {
    const params = notchedBin({});
    clearMeshImprintCache();
    await prepareMeshImprints(params, module);
    const generate = getGenerateBin();
    const plain = solidOf(generate(solidBinParams([]), undefined, true));
    const imprinted = solidOf(generate(params, undefined, true));
    const removed = plain.volume() - imprinted.volume();
    const components = imprinted.decompose();
    const componentCount = components.length;
    components.forEach((c) => c.delete());
    plain.delete();
    imprinted.delete();

    expect(removed).toBeCloseTo(3840, 0);
    expect(componentCount).toBe(1);
  }, 120_000);

  it('leaves no ledge in the notch with a clearance', async () => {
    const params = notchedBin({ clearance: 0.5 });
    clearMeshImprintCache();
    await prepareMeshImprints(params, module);
    const imprinted = solidOf(getGenerateBin()(params, undefined, true));

    const { innerW, innerD, wallHeight } = deriveDimensions(params, true);
    const floor = SOCKET_HEIGHT + wallHeight - 8;
    const ox = -innerW / 2 + 10;
    const oy = -innerD / 2 + 10;
    const probe = module.Manifold.cube([10, 18, 7.8], false).translate([
      ox + 13,
      oy + 1,
      floor + 0.1,
    ]);
    const left = imprinted.intersect(probe);
    const material = left.volume();
    left.delete();
    probe.delete();
    imprinted.delete();

    expect(material).toBeLessThan(0.01);
  }, 120_000);
});

describe('mesh imprint clearance and chamfer on curved tools', () => {
  interface Box2 {
    minX: number;
    maxX: number;
    minY: number;
    maxY: number;
  }

  function soupOf(shape: Manifold): Float32Array {
    const gm = shape.getMesh();
    const soup = new Float32Array(gm.triVerts.length * 3);
    for (let i = 0; i < gm.triVerts.length; i++) {
      const v = gm.triVerts[i];
      soup[i * 3] = gm.vertProperties[v * gm.numProp];
      soup[i * 3 + 1] = gm.vertProperties[v * gm.numProp + 1];
      soup[i * 3 + 2] = gm.vertProperties[v * gm.numProp + 2];
    }
    return soup;
  }

  async function importTool(
    name: string,
    shape: Manifold,
    rotation: { x: number; y: number; z: number }
  ): Promise<MeshAsset> {
    const soup = soupOf(shape);
    shape.delete();
    const imported = await importMeshFromStl(
      buildSTLBuffer(soup, new Float32Array(soup.length), name),
      `${name}.stl`,
      rotation,
      module
    );
    if (!isOk(imported)) throw new Error(`${name} import failed: ${imported.error.message}`);
    return imported.value.asset;
  }

  /** A wick spool: two Ø46 flanges on a Ø16 hub, 15mm long. Built axis-up
   *  (its lay-flat pose) and imported turned 90° about X, so it lies on its
   *  side the way the report placed it: every pocket wall is curved. */
  function buildSpool(): Manifold {
    const flangeA = module.Manifold.cylinder(1.5, 23, 23, 96);
    const hub = module.Manifold.cylinder(12, 8, 8, 64).translate([0, 0, 1.5]);
    const flangeB = module.Manifold.cylinder(1.5, 23, 23, 96).translate([0, 0, 13.5]);
    const spool = module.Manifold.union([flangeA, hub, flangeB]);
    flangeA.delete();
    hub.delete();
    flangeB.delete();
    return spool;
  }

  /** Bounding boxes of the pocket holes in the bin's section at world `z`,
   *  restricted to those overlapping `within`, front to back. */
  function holeBoxesAt(
    mesh: { vertices: Float32Array; indices: Uint32Array },
    z: number,
    within: Box2
  ): Box2[] {
    const m = new module.Mesh({
      numProp: 3,
      vertProperties: mesh.vertices,
      triVerts: mesh.indices,
    });
    m.merge();
    const solid = new module.Manifold(m);
    const section = solid.slice(z);
    const rings = section.toPolygons();
    section.delete();
    solid.delete();
    const boxes: Box2[] = [];
    for (const ring of rings) {
      let area = 0;
      const box: Box2 = { minX: Infinity, maxX: -Infinity, minY: Infinity, maxY: -Infinity };
      for (let i = 0; i < ring.length; i++) {
        const [x1, y1] = ring[i];
        const [x2, y2] = ring[(i + 1) % ring.length];
        area += x1 * y2 - x2 * y1;
        box.minX = Math.min(box.minX, x1);
        box.maxX = Math.max(box.maxX, x1);
        box.minY = Math.min(box.minY, y1);
        box.maxY = Math.max(box.maxY, y1);
      }
      if (area >= 0) continue;
      const outside =
        box.maxX < within.minX ||
        box.minX > within.maxX ||
        box.maxY < within.minY ||
        box.minY > within.maxY;
      if (!outside) boxes.push(box);
    }
    return boxes.sort((a, b) => a.minY - b.minY);
  }

  const width = (b: Box2): number => b.maxX - b.minX;
  const depth = (b: Box2): number => b.maxY - b.minY;

  let spool: MeshAsset;
  let solidTop = 0;
  let within: Box2 = { minX: 0, maxX: 0, minY: 0, maxY: 0 };

  const spoolCutout = (overrides: Partial<Cutout>): Cutout =>
    meshCutout({
      meshId: 'spool',
      x: 10,
      y: 20,
      width: spool.sizeMm.x,
      depth: spool.sizeMm.y,
      cutDepth: 24,
      ...overrides,
    });
  const spoolBin = (overrides: Partial<Cutout>): BinParams =>
    solidBinParams([spoolCutout(overrides)], { spool });

  beforeAll(async () => {
    spool = await importTool('spool', buildSpool(), { x: 90, y: 0, z: 0 });
    const { innerW, innerD, wallHeight } = deriveDimensions(spoolBin({}), true);
    solidTop = SOCKET_HEIGHT + wallHeight - GRIDFINITY_SPEC.LIP_SMALL_TAPER;
    within = {
      minX: -innerW / 2 + 10 - 5,
      maxX: -innerW / 2 + 10 + spool.sizeMm.x + 5,
      minY: -innerD / 2 + 20 - 5,
      maxY: -innerD / 2 + 20 + spool.sizeMm.y + 5,
    };
  }, 120_000);

  it('lies on its side after import', () => {
    expect(spool.sizeMm.x).toBeCloseTo(46, 0);
    expect(spool.sizeMm.y).toBeCloseTo(15, 0);
    expect(spool.sizeMm.z).toBeCloseTo(46, 0);
  });

  it('grows a curved trough by the clearance instead of skirting the silhouette (#4080)', async () => {
    clearMeshImprintCache();
    await prepareMeshImprints(spoolBin({ clearance: 1 }), module);
    const generate = getGenerateBin();
    const tight = generate(spoolBin({}), undefined, true);
    const loose = generate(spoolBin({ clearance: 1 }), undefined, true);

    // Halfway down only the two flange discs reach: two slots, thin in Y. The
    // old silhouette skirt showed up here as a third ring around the whole
    // tool, 1mm wide and the full depth, touching neither slot.
    const z = solidTop - 12;
    const tightSlots = holeBoxesAt(tight, z, within);
    const looseSlots = holeBoxesAt(loose, z, within);
    expect(tightSlots).toHaveLength(2);
    expect(looseSlots).toHaveLength(2);
    for (let i = 0; i < 2; i++) {
      // 1mm of slack against each flange face, the way a straight wall gets it.
      expect(depth(looseSlots[i]) - depth(tightSlots[i])).toBeGreaterThan(1.9);
      expect(depth(looseSlots[i]) - depth(tightSlots[i])).toBeLessThan(2.1);
      // Along the chord the disc curves away, so the growth is a ball's.
      expect(width(looseSlots[i]) - width(tightSlots[i])).toBeGreaterThan(1.6);
      expect(width(looseSlots[i]) - width(tightSlots[i])).toBeLessThan(2.8);
    }

    // The floor stays where the cut depth put it: the spool rests on it.
    const slot = tightSlots[0];
    const region = {
      minX: (slot.minX + slot.maxX) / 2 - 4,
      maxX: (slot.minX + slot.maxX) / 2 + 4,
      minY: slot.minY - 1,
      maxY: slot.maxY + 1,
    };
    const tightFloor = minZInRegion(tight, region);
    const looseFloor = minZInRegion(loose, region);
    expect(tightFloor).toBeLessThan(solidTop - 23);
    expect(looseFloor).toBeGreaterThan(solidTop - 24 - 0.05);
    expect(looseFloor).toBeLessThan(solidTop - 23);
  }, 180_000);

  it('bevels the real opening at 45° instead of ringing the silhouette (#4079)', async () => {
    clearMeshImprintCache();
    await prepareMeshImprints(spoolBin({}), module);
    const generate = getGenerateBin();

    // A 5mm cut opens as two chords far narrower than the 46mm silhouette; the
    // old rings of the silhouette floated in solid material around them.
    // The bevel is measured against the plain opening at the surface: a 45°
    // cone from the rim reaches `chamfer - depth` past it, while the chord
    // itself keeps narrowing with depth as the disc curves in.
    const plain = generate(spoolBin({ cutDepth: 5 }), undefined, true);
    const beveled = generate(spoolBin({ cutDepth: 5, chamferWidth: 2 }), undefined, true);
    const opening = holeBoxesAt(plain, solidTop - 0.02, within);
    expect(opening).toHaveLength(2);
    for (const [below, reach] of [
      [0.2, 1.8],
      [1.0, 1.0],
      [1.8, 0.2],
    ] as const) {
      const b = holeBoxesAt(beveled, solidTop - below, within);
      expect(b, `depth ${below}`).toHaveLength(2);
      for (let i = 0; i < 2; i++) {
        const dx = width(b[i]) - width(opening[i]);
        const dy = depth(b[i]) - depth(opening[i]);
        expect(Math.abs(dx - 2 * reach), `depth ${below} slot ${i} dx=${dx}`).toBeLessThan(0.3);
        expect(Math.abs(dy - 2 * reach), `depth ${below} slot ${i} dy=${dy}`).toBeLessThan(0.3);
        expect(width(b[i])).toBeLessThan(spool.sizeMm.x - 8);
      }
    }
    // Below the bevel the pocket is the tool's own section again.
    const under = holeBoxesAt(plain, solidTop - 2.6, within);
    const underBeveled = holeBoxesAt(beveled, solidTop - 2.6, within);
    expect(underBeveled).toHaveLength(2);
    for (let i = 0; i < 2; i++) {
      expect(Math.abs(width(underBeveled[i]) - width(under[i]))).toBeLessThan(0.1);
      expect(Math.abs(depth(underBeveled[i]) - depth(under[i]))).toBeLessThan(0.1);
    }

    // The reported 24mm cut opens as one ring; the bevel is a continuous 45°
    // rim around it, not a staircase of offset rings.
    const deepPlain = generate(spoolBin({}), undefined, true);
    const deep = generate(spoolBin({ chamferWidth: 2 }), undefined, true);
    const deepOpening = holeBoxesAt(deepPlain, solidTop - 0.02, within);
    expect(deepOpening).toHaveLength(1);
    for (const [below, reach] of [
      [0.2, 1.8],
      [1.0, 1.0],
      [1.8, 0.2],
    ] as const) {
      const b = holeBoxesAt(deep, solidTop - below, within);
      expect(b, `depth ${below}`).toHaveLength(1);
      expect(
        Math.abs(width(b[0]) - width(deepOpening[0]) - 2 * reach),
        `depth ${below}`
      ).toBeLessThan(0.3);
      expect(
        Math.abs(depth(b[0]) - depth(deepOpening[0]) - 2 * reach),
        `depth ${below}`
      ).toBeLessThan(0.3);
    }
  }, 240_000);

  it('rounds the real opening along a quarter circle', async () => {
    clearMeshImprintCache();
    await prepareMeshImprints(spoolBin({}), module);
    const generate = getGenerateBin();
    const plain = generate(spoolBin({}), undefined, true);
    const rounded = generate(spoolBin({ chamferWidth: 2, entryProfile: 'round' }), undefined, true);
    const opening = holeBoxesAt(plain, solidTop - 0.02, within);
    expect(opening).toHaveLength(1);
    // A 2mm round has reached 2 - sqrt(4 - (2 - below)²) past the opening.
    for (const [below, reach] of [
      [0.2, 1.13],
      [1.0, 0.27],
      [1.8, 0.01],
    ] as const) {
      const b = holeBoxesAt(rounded, solidTop - below, within);
      expect(b, `depth ${below}`).toHaveLength(1);
      expect(Math.abs(width(b[0]) - width(opening[0]) - 2 * reach), `depth ${below}`).toBeLessThan(
        0.3
      );
    }
  }, 240_000);
});

describe('mesh imprint on a socketed base (preview)', () => {
  function socketedParams(halfSockets: boolean, cutouts: Cutout[]): BinParams {
    return buildParams({
      width: 1,
      depth: 4,
      height: 6,
      style: 'solid',
      base: { ...DEFAULT_BIN_PARAMS.base, solid: true, halfSockets },
      cutouts,
      meshAssets: { 'asset-1': toolAsset },
    });
  }

  /**
   * Grid cells (of `pitch` mm) that own a triangle centroid on the bottom
   * plane: one per socket foot that made it into the mesh. Optionally only
   * centroids inside a world-XY window.
   */
  function bottomCells(
    m: { vertices: Float32Array; indices: Uint32Array },
    pitch: number,
    within?: { minX: number; maxX: number; minY: number; maxY: number }
  ): Set<string> {
    const { vertices: v, indices } = m;
    const cells = new Set<string>();
    for (let t = 0; t < indices.length; t += 3) {
      let cx = 0;
      let cy = 0;
      let cz = 0;
      for (let k = 0; k < 3; k++) {
        const i = indices[t + k];
        cx += v[i * 3] / 3;
        cy += v[i * 3 + 1] / 3;
        cz += v[i * 3 + 2] / 3;
      }
      if (cz > 0.3) continue;
      if (within && (cx < within.minX || cx > within.maxX || cy < within.minY || cy > within.maxY))
        continue;
      cells.add(`${Math.floor(cx / pitch)},${Math.floor(cy / pitch)}`);
    }
    return cells;
  }

  it('keeps every socket foot in the preview mesh', async () => {
    // The preview meshes the base socket separately and the feet do not weld
    // to the body, so an imprint that keeps only the largest component erases
    // every foot the vertex weld happens to miss.
    for (const halfSockets of [true, false]) {
      const params = socketedParams(halfSockets, [meshCutout()]);
      clearMeshImprintCache();
      await prepareMeshImprints(params, module);
      const generate = getGenerateBin();
      const pitch = halfSockets ? 21 : 42;
      const plain = bottomCells(generate(socketedParams(halfSockets, []), undefined, false), pitch);
      const preview = bottomCells(generate(params, undefined, false), pitch);
      const exported = bottomCells(generate(params, undefined, true), pitch);
      expect(plain.size, `halfSockets=${halfSockets}`).toBe(halfSockets ? 16 : 8);
      expect(preview, `halfSockets=${halfSockets} preview`).toEqual(plain);
      expect(exported, `halfSockets=${halfSockets} export`).toEqual(plain);
    }
  }, 240_000);

  it('carves the socket under a pocket deeper than the body, keeping the other feet', async () => {
    const deep = meshCutout({ x: 5, y: 60, cutDepth: 1000 });
    const params = socketedParams(true, [deep]);
    clearMeshImprintCache();
    await prepareMeshImprints(params, module);
    const generate = getGenerateBin();
    const preview = generate(params, undefined, false);
    const exported = generate(params, undefined, true);

    const { innerW, innerD, innerOffsetX, innerOffsetY } = deriveDimensions(params, false);
    const footprint = {
      minX: -innerW / 2 + innerOffsetX + deep.x + 1,
      maxX: -innerW / 2 + innerOffsetX + deep.x + deep.width - 1,
      minY: -innerD / 2 + innerOffsetY + deep.y + 1,
      maxY: -innerD / 2 + innerOffsetY + deep.y + deep.depth - 1,
    };
    // Through-cut: nothing left on the bottom plane inside the footprint.
    expect(bottomCells(preview, 21, footprint).size).toBe(0);
    expect(bottomCells(exported, 21, footprint).size).toBe(0);
    // The feet the pocket does not touch survive, and preview matches export.
    const outside = bottomCells(preview, 21);
    expect(outside.size).toBeGreaterThan(8);
    expect(outside).toEqual(bottomCells(exported, 21));
  }, 240_000);
});
