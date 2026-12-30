import { describe, it, expect } from 'vitest';
import { splitLipMesh, lipGridIsNonTrivial, computeLipColoredMesh } from './lipSeamSplitter';
import { FeatureTag } from '@/shared/types/generation';
import type { FaceGroupData } from '@/shared/types/generation';
import type { LipGeom } from './lipCornerClassifier';

function triArea(t: ArrayLike<number>): number {
  const ux = t[3] - t[0],
    uy = t[4] - t[1],
    uz = t[5] - t[2];
  const vx = t[6] - t[0],
    vy = t[7] - t[1],
    vz = t[8] - t[2];
  const cx = uy * vz - uz * vy;
  const cy = uz * vx - ux * vz;
  const cz = ux * vy - uy * vx;
  return 0.5 * Math.sqrt(cx * cx + cy * cy + cz * cz);
}

/** A back wall quad (y=5, x∈[-10,10], z∈[0,10]) as two lip triangles. */
const QUAD: number[][] = [
  [-10, 5, 0, 10, 5, 0, 10, 5, 10],
  [-10, 5, 0, 10, 5, 10, -10, 5, 10],
];
// floorZ === minZ: this fixture is a bare quad, not a real lip, so no support
// skirt has to be cut away from the colored region.
const GEOM: LipGeom = { cx: 0, cy: 0, minZ: 0, maxZ: 10, floorZ: 0 };
const FACE_GROUPS: FaceGroupData[] = [{ start: 0, count: 6, tag: FeatureTag.LIP }];

function run(counts: { corners: 1 | 2 | 4; bands: 1 | 2 | 4 }) {
  return splitLipMesh({
    triangleCount: QUAD.length,
    faceGroups: FACE_GROUPS,
    getTriangle: (i) => QUAD[i],
    geom: GEOM,
    counts,
  });
}

describe('lipSeamSplitter', () => {
  it('flags non-trivial grids only when an axis exceeds 1', () => {
    expect(lipGridIsNonTrivial({ corners: 1, bands: 1 })).toBe(false);
    expect(lipGridIsNonTrivial({ corners: 2, bands: 1 })).toBe(true);
    expect(lipGridIsNonTrivial({ corners: 1, bands: 2 })).toBe(true);
  });

  it('conserves total area when splitting (2 corners × 2 bands)', () => {
    const inputArea = QUAD.reduce((s, t) => s + triArea(t), 0);
    const { positions, triZones } = run({ corners: 2, bands: 2 });
    let outArea = 0;
    for (let i = 0; i < triZones.length; i++)
      outArea += triArea(positions.subarray(i * 9, i * 9 + 9));
    expect(outArea).toBeCloseTo(inputArea, 4);
  });

  it('emits sub-triangles that each lie wholly in one cell (no straddling seams)', () => {
    const { positions, triZones } = run({ corners: 4, bands: 2 });
    // Seam planes for this quad: x=0 (corners=4) and z=5 (bands=2). y=0 split
    // doesn't bisect the all-back quad. Every sub-triangle must stay on one
    // side of x=0 and z=5.
    for (let i = 0; i < triZones.length; i++) {
      const t = positions.subarray(i * 9, i * 9 + 9);
      const xs = [t[0], t[3], t[6]];
      const zs = [t[2], t[5], t[8]];
      const allXNeg = xs.every((x) => x <= 1e-6);
      const allXPos = xs.every((x) => x >= -1e-6);
      const allZLo = zs.every((z) => z <= 5 + 1e-6);
      const allZHi = zs.every((z) => z >= 5 - 1e-6);
      expect(allXNeg || allXPos).toBe(true);
      expect(allZLo || allZHi).toBe(true);
    }
  });

  it('produces all four expected cells for the back wall (2×2)', () => {
    const { triZones } = run({ corners: 4, bands: 2 });
    const unique = new Set(triZones);
    expect(unique).toContain('lip:backLeft:0');
    expect(unique).toContain('lip:backLeft:1');
    expect(unique).toContain('lip:backRight:0');
    expect(unique).toContain('lip:backRight:1');
  });

  it('passes a non-lip triangle clear of every seam through unchanged', () => {
    const res = splitLipMesh({
      triangleCount: 1,
      faceGroups: [{ start: 0, count: 3, tag: FeatureTag.SCOOP }],
      getTriangle: () => [1, 1, 0, 2, 1, 0, 1, 2, 0],
      geom: GEOM,
      counts: { corners: 4, bands: 4 },
    });
    expect(res.triZones).toEqual(['scoop']);
    expect(Array.from(res.positions)).toEqual([1, 1, 0, 2, 1, 0, 1, 2, 0]);
  });

  // The welded export mesh keeps an open edge wherever the two triangles on a
  // shared edge get different cut vertices there.
  function seamVertices(
    res: ReturnType<typeof splitLipMesh>,
    tag: number,
    onSeam: (x: number, z: number) => boolean
  ): Set<string> {
    const keys = new Set<string>();
    for (let i = 0; i < res.triTags.length; i++) {
      if (res.triTags[i] !== tag) continue;
      for (let v = 0; v < 3; v++) {
        const b = i * 9 + v * 3;
        const [x, y, z] = [res.positions[b], res.positions[b + 1], res.positions[b + 2]];
        if (onSeam(x, z)) keys.add(`${x},${y},${z}`);
      }
    }
    return keys;
  }

  it('cuts a non-lip neighbor at the same seam vertex as the lip triangle', () => {
    const lip = [-10, 5, 0, 10, 5, 10, -10, 5, 10];
    const body = [10, 5, 10, -10, 5, 0, 10, 5, 0];
    const res = splitLipMesh({
      triangleCount: 2,
      faceGroups: [
        { start: 0, count: 3, tag: FeatureTag.LIP },
        { start: 3, count: 3, tag: FeatureTag.SCOOP },
      ],
      getTriangle: (i) => (i === 0 ? lip : body),
      geom: GEOM,
      counts: { corners: 1, bands: 2 },
    });
    const onSeam = (x: number, z: number): boolean => z === 5 && Math.abs(x) < 10;
    expect(res.triZones.filter((z) => z === 'scoop').length).toBeGreaterThan(1);
    expect(seamVertices(res, FeatureTag.SCOOP, onSeam)).toEqual(
      seamVertices(res, FeatureTag.LIP, onSeam)
    );
    expect(seamVertices(res, FeatureTag.LIP, onSeam).size).toBe(1);
  });

  it('cuts a shared edge at a bit-identical vertex whichever way it is walked', () => {
    // Interpolating this edge from P and from Q lands on different float32 values.
    const p = [2.875, 8.5, 2.5];
    const q = [-9, 8.875, 5];
    const cutZ = 3.3315041065216064;
    const res = splitLipMesh({
      triangleCount: 2,
      faceGroups: [
        { start: 0, count: 3, tag: FeatureTag.BASE },
        { start: 3, count: 3, tag: FeatureTag.SCOOP },
      ],
      getTriangle: (i) => (i === 0 ? [...p, ...q, 20, 20, 2.5] : [...q, ...p, -20, -20, 2.5]),
      geom: null,
      counts: { corners: 1, bands: 1 },
      topAccentCutZ: cutZ,
    });
    const onCut = (_x: number, z: number): boolean => Math.abs(z - cutZ) < 1e-4;
    const shared = [...seamVertices(res, FeatureTag.BASE, onCut)].filter((k) =>
      seamVertices(res, FeatureTag.SCOOP, onCut).has(k)
    );
    expect(shared).toHaveLength(1);
  });

  it('does not duplicate a triangle lying on a seam plane', () => {
    // Horizontal quad at z=5, coincident with the bands=2 seam (z = minZ + 5).
    // An inclusive-both halfspace test would emit it in both halves, doubling area.
    const onSeam: number[][] = [
      [-10, 5, 5, 10, 5, 5, 10, -5, 5],
      [-10, 5, 5, 10, -5, 5, -10, -5, 5],
    ];
    const res = splitLipMesh({
      triangleCount: onSeam.length,
      faceGroups: [{ start: 0, count: 6, tag: FeatureTag.LIP }],
      getTriangle: (i) => onSeam[i],
      geom: GEOM,
      counts: { corners: 1, bands: 2 },
    });
    const inputArea = onSeam.reduce((s, t) => s + triArea(t), 0);
    let outArea = 0;
    for (let i = 0; i < res.triZones.length; i++)
      outArea += triArea(res.positions.subarray(i * 9, i * 9 + 9));
    expect(outArea).toBeCloseTo(inputArea, 4);
  });

  it('skips the split when the grid is uniform (lipUniform), classifying in place', () => {
    const base = {
      triangleCount: QUAD.length,
      faceGroups: FACE_GROUPS,
      getTriangle: (i: number) => QUAD[i],
      geom: GEOM,
      counts: { corners: 2 as const, bands: 2 as const },
    };
    // Differing colors → re-tessellate (positions populated).
    expect(computeLipColoredMesh(base).positions).not.toBeNull();
    // Uniform → no seams to honor: classify in place (positions null), one zone
    // per original triangle.
    const uniform = computeLipColoredMesh({ ...base, lipUniform: true });
    expect(uniform.positions).toBeNull();
    expect(uniform.triZones).toHaveLength(QUAD.length);
  });
});

describe('lip color floor', () => {
  // A 6u bin's outer face over the lip: skirt bottom 39.3, wall top 42, peak
  // 46.3, floor 42.32. One quad, exactly as the kernel tessellates the flush
  // wall/lip face.
  const FLOOR_Z = 42.32;
  const FACE: number[][] = [
    [-10, 5, 39.3, 10, 5, 39.3, 10, 5, 46.3],
    [-10, 5, 39.3, 10, 5, 46.3, -10, 5, 46.3],
  ];
  const LIP_GEOM: LipGeom = { cx: 0, cy: 0, minZ: 39.3, maxZ: 46.3, floorZ: FLOOR_Z };

  const run = (counts: { corners: 1 | 2 | 4; bands: 1 | 2 | 4 }, lipUniform: boolean) =>
    computeLipColoredMesh({
      triangleCount: FACE.length,
      faceGroups: FACE_GROUPS,
      getTriangle: (i) => FACE[i],
      geom: LIP_GEOM,
      counts,
      lipUniform,
    });

  it('cuts a uniform lip at the floor so the skirt keeps the body color', () => {
    // The whole point of #3705: with one lip color there are no seams, but the
    // face still has to be cut or its centroid paints the skirt too.
    const { triZones, positions } = run({ corners: 1, bands: 1 }, true);
    expect(positions).not.toBeNull();
    for (let i = 0; i < triZones.length; i++) {
      const t = positions!.subarray(i * 9, i * 9 + 9);
      const cz = (t[2] + t[5] + t[8]) / 3;
      expect(triZones[i]).toBe(cz <= FLOOR_Z ? 'body' : 'lip:frontLeft:0');
    }
    expect(triZones).toContain('body');
    expect(triZones).toContain('lip:frontLeft:0');
  });

  it('never lands a band below the floor', () => {
    const { triZones, positions } = run({ corners: 1, bands: 4 }, false);
    for (let i = 0; i < triZones.length; i++) {
      const t = positions!.subarray(i * 9, i * 9 + 9);
      const cz = (t[2] + t[5] + t[8]) / 3;
      if (cz <= FLOOR_Z) expect(triZones[i]).toBe('body');
    }
    // Bands still span the full 0..3 range, just over [floorZ, maxZ].
    expect(new Set(triZones)).toEqual(
      new Set(['body', 'lip:frontLeft:0', 'lip:frontLeft:1', 'lip:frontLeft:2', 'lip:frontLeft:3'])
    );
  });

  it('conserves area across the floor cut', () => {
    const inputArea = FACE.reduce((s, t) => s + triArea(t), 0);
    const { triZones, positions } = run({ corners: 1, bands: 1 }, true);
    let outArea = 0;
    for (let i = 0; i < triZones.length; i++)
      outArea += triArea(positions!.subarray(i * 9, i * 9 + 9));
    expect(outArea).toBeCloseTo(inputArea, 4);
  });
});

describe('top accent cut', () => {
  // A back wall quad tagged as plain body (no lip), y=5, x∈[-10,10], z∈[0,10].
  const BODY_QUAD: number[][] = [
    [-10, 5, 0, 10, 5, 0, 10, 5, 10],
    [-10, 5, 0, 10, 5, 10, -10, 5, 10],
  ];
  const BODY_FG: FaceGroupData[] = [{ start: 0, count: 6, tag: FeatureTag.UNKNOWN }];

  it('splits body geometry at the cut plane and colors above it top-accent (no lip)', () => {
    const cutZ = 7;
    const { triZones, positions } = computeLipColoredMesh({
      triangleCount: BODY_QUAD.length,
      faceGroups: BODY_FG,
      getTriangle: (i) => BODY_QUAD[i],
      geom: null,
      counts: { corners: 1, bands: 1 },
      topAccentCutZ: cutZ,
    });
    expect(positions).not.toBeNull(); // the cut forces re-tessellation
    // Every output triangle sits wholly on one side of the cut plane and is
    // colored accordingly.
    for (let i = 0; i < triZones.length; i++) {
      const t = positions!.subarray(i * 9, i * 9 + 9);
      const cz = (t[2] + t[5] + t[8]) / 3;
      expect(triZones[i]).toBe(cz > cutZ ? 'topAccent' : 'body');
    }
    expect(triZones).toContain('topAccent');
    expect(triZones).toContain('body');
  });

  it('conserves area across the cut', () => {
    const inputArea = BODY_QUAD.reduce((s, t) => s + triArea(t), 0);
    const { triZones, positions } = computeLipColoredMesh({
      triangleCount: BODY_QUAD.length,
      faceGroups: BODY_FG,
      getTriangle: (i) => BODY_QUAD[i],
      geom: null,
      counts: { corners: 1, bands: 1 },
      topAccentCutZ: 4.2,
    });
    let outArea = 0;
    for (let i = 0; i < triZones.length; i++)
      outArea += triArea(positions!.subarray(i * 9, i * 9 + 9));
    expect(outArea).toBeCloseTo(inputArea, 4);
  });

  it('top accent wins over lip cells above the cut plane', () => {
    // Lip skirt z∈[0,10]; cut at 7 → lip pieces above 7 become top-accent,
    // below stay their lip cell.
    const { triZones, positions } = computeLipColoredMesh({
      triangleCount: QUAD.length,
      faceGroups: FACE_GROUPS,
      getTriangle: (i) => QUAD[i],
      geom: GEOM,
      counts: { corners: 1, bands: 1 },
      topAccentCutZ: 7,
    });
    for (let i = 0; i < triZones.length; i++) {
      const t = positions!.subarray(i * 9, i * 9 + 9);
      const cz = (t[2] + t[5] + t[8]) / 3;
      expect(triZones[i]).toBe(cz > 7 ? 'topAccent' : 'lip:frontLeft:0');
    }
    expect(triZones).toContain('topAccent');
    expect(triZones).toContain('lip:frontLeft:0');
  });

  it('classifies in place (no split) when allowSplit is false, using the centroid', () => {
    // The hit-test path keeps triZones 1:1 with input triangles. tri0 centroid
    // z≈3.3 (below), tri1 centroid z≈6.7 (above) for a cut at 5.
    const { triZones, positions } = computeLipColoredMesh({
      triangleCount: BODY_QUAD.length,
      faceGroups: BODY_FG,
      getTriangle: (i) => BODY_QUAD[i],
      geom: null,
      counts: { corners: 1, bands: 1 },
      topAccentCutZ: 5,
      allowSplit: false,
    });
    expect(positions).toBeNull();
    expect(triZones).toEqual(['body', 'topAccent']);
  });

  it('cuts a bottom band up from the mesh floor, on the same wall', () => {
    const bottomCutZ = 3;
    const { triZones, positions } = computeLipColoredMesh({
      triangleCount: BODY_QUAD.length,
      faceGroups: BODY_FG,
      getTriangle: (i) => BODY_QUAD[i],
      geom: null,
      counts: { corners: 1, bands: 1 },
      bottomAccentCutZ: bottomCutZ,
    });
    expect(positions).not.toBeNull(); // the cut alone forces re-tessellation
    for (let i = 0; i < triZones.length; i++) {
      const t = positions!.subarray(i * 9, i * 9 + 9);
      const cz = (t[2] + t[5] + t[8]) / 3;
      expect(triZones[i]).toBe(cz <= bottomCutZ ? 'bottomAccent' : 'body');
    }
    expect(triZones).toContain('bottomAccent');
    expect(triZones).toContain('body');
  });

  it('gives a face on the plane to the bottom band, on either side of its float32 height', () => {
    const cut = 6.55;
    for (const z of [cut - 2e-6, cut, cut + 2e-6]) {
      const mesh = [
        // The floor, a wall that stands on it, and the wall below it.
        [0, 0, z, 10, 0, z, 10, 10, z],
        [0, 0, z, 10, 0, z, 10, 0, 20],
        [0, 0, z, 10, 0, 0, 10, 0, z],
      ];
      const { triZones, positions } = computeLipColoredMesh({
        triangleCount: mesh.length,
        faceGroups: [{ start: 0, count: 9, tag: FeatureTag.BASE }],
        getTriangle: (i) => mesh[i],
        geom: null,
        counts: { corners: 1, bands: 1 },
        bottomAccentCutZ: cut,
      });
      expect(triZones).toEqual(['bottomAccent', 'body', 'bottomAccent']);
      expect(positions).toEqual(new Float32Array(mesh.flat()));
    }
  });

  it('bottom accent wins over the socket zone it covers', () => {
    // A socket-tagged skirt is what `base` would otherwise paint; the band
    // overrides it, which is what makes the band "the bottom N mm of the part".
    const socketFG: FaceGroupData[] = [{ start: 0, count: 6, tag: FeatureTag.SOCKET }];
    const { triZones } = computeLipColoredMesh({
      triangleCount: BODY_QUAD.length,
      faceGroups: socketFG,
      getTriangle: (i) => BODY_QUAD[i],
      geom: null,
      counts: { corners: 1, bands: 1 },
      bottomAccentCutZ: 4,
      allowSplit: false,
    });
    // tri0 centroid z≈3.3 (inside the band), tri1 z≈6.7 (above it).
    expect(triZones).toEqual(['bottomAccent', 'base']);
  });

  it('leaves text on the Text zone in both bands, whichever path classifies it', () => {
    const textFG: FaceGroupData[] = [{ start: 0, count: 6, tag: FeatureTag.TEXT }];
    const input = {
      triangleCount: BODY_QUAD.length,
      faceGroups: textFG,
      getTriangle: (i: number) => BODY_QUAD[i],
      geom: null,
      counts: { corners: 1, bands: 1 },
      topAccentCutZ: 7,
      bottomAccentCutZ: 3,
    } as const;
    expect(computeLipColoredMesh({ ...input, allowSplit: false }).triZones).toEqual([
      'text',
      'text',
    ]);
    expect(new Set(computeLipColoredMesh(input).triZones)).toEqual(new Set(['text']));
  });

  it('still cuts text at the plane, so its edges meet the wall it shares them with', () => {
    // A glyph side skipping the cut would leave a T-junction on the neighbouring
    // wall triangle, which the wall's own cut vertex lands on.
    const textFG: FaceGroupData[] = [{ start: 0, count: 6, tag: FeatureTag.TEXT }];
    const cut = (faceGroups: FaceGroupData[]) =>
      computeLipColoredMesh({
        triangleCount: BODY_QUAD.length,
        faceGroups,
        getTriangle: (i) => BODY_QUAD[i],
        geom: null,
        counts: { corners: 1, bands: 1 },
        topAccentCutZ: 7,
      }).positions;
    expect(cut(textFG)).toEqual(cut(BODY_FG));
  });

  it('leaves no triangle unclaimed when the two bands tile a short wall', () => {
    // `accentCutPlanes` clamps a colliding pair onto one plane; every piece must
    // then land in exactly one band, with no body left between them.
    const { triZones, positions } = computeLipColoredMesh({
      triangleCount: BODY_QUAD.length,
      faceGroups: BODY_FG,
      getTriangle: (i) => BODY_QUAD[i],
      geom: null,
      counts: { corners: 1, bands: 1 },
      topAccentCutZ: 6,
      bottomAccentCutZ: 6,
    });
    expect(new Set(triZones)).toEqual(new Set(['topAccent', 'bottomAccent']));
    // Area is conserved, so the tiling covers the wall rather than dropping it.
    const inputArea = BODY_QUAD.reduce((sum, t) => sum + triArea(t), 0);
    let outArea = 0;
    for (let i = 0; i < triZones.length; i++) {
      outArea += triArea(positions!.subarray(i * 9, i * 9 + 9));
    }
    expect(outArea).toBeCloseTo(inputArea, 4);
  });

  it('conserves area across both cuts at once', () => {
    const inputArea = BODY_QUAD.reduce((sum, t) => sum + triArea(t), 0);
    const { triZones, positions } = computeLipColoredMesh({
      triangleCount: BODY_QUAD.length,
      faceGroups: BODY_FG,
      getTriangle: (i) => BODY_QUAD[i],
      geom: null,
      counts: { corners: 1, bands: 1 },
      topAccentCutZ: 8.3,
      bottomAccentCutZ: 2.1,
    });
    let outArea = 0;
    for (let i = 0; i < triZones.length; i++) {
      outArea += triArea(positions!.subarray(i * 9, i * 9 + 9));
    }
    expect(outArea).toBeCloseTo(inputArea, 4);
    expect(new Set(triZones)).toEqual(new Set(['topAccent', 'body', 'bottomAccent']));
  });
});
