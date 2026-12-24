import { describe, it, expect } from 'vitest';
import { mm } from '@gridfinity/branded-types';
import { DEFAULT_BASEPLATE_PARAMS } from '@/core/baseplateDefaults';
import type { StoredBaseplateParams } from '@/core/types';
import type { ResolvedBaseplateParams } from '@/shared/types/bin';
import { generateBaseplateDirect } from '@/shared/generation/directMesh';
import { buildFullParams } from '@/features/baseplate/utils/buildFullParams';
import {
  computeBaseplateTiling,
  pieceToBaseplateParams,
} from '@/features/baseplate/utils/splitPlanner';
import { buildFitCheckParts } from '@/features/baseplate/utils/fitCheck';
import type { FitCheckPiece } from '@/features/baseplate/utils/fitCheck';

const GRID = 42;
const BED = 180;

const STORED: StoredBaseplateParams = {
  ...DEFAULT_BASEPLATE_PARAMS,
  paddingLeft: mm(6),
  paddingRight: mm(9),
  paddingFront: mm(4),
  paddingBack: mm(8),
  connectorNubs: true,
  connectorStyle: 'dovetail',
  connectorFitOffset: 0.15,
};

type PlatePiece = Pick<FitCheckPiece, 'label' | 'params'>;

interface Seam {
  readonly atMm: number;
  readonly before: ResolvedBaseplateParams;
  readonly after: ResolvedBaseplateParams;
}

function seamsAlong(
  pieces: readonly { readonly params: ResolvedBaseplateParams }[],
  axis: 'x' | 'y',
  startPaddingMm: number
): Seam[] {
  const seams: Seam[] = [];
  let at = startPaddingMm;
  for (let i = 0; i < pieces.length - 1; i++) {
    const p = pieces[i].params;
    at += (axis === 'x' ? p.width : p.depth) * GRID;
    seams.push({ atMm: at, before: p, after: pieces[i + 1].params });
  }
  return seams;
}

function connectorKeys(p: ResolvedBaseplateParams) {
  return {
    connectorNubs: p.connectorNubs,
    connectorStyle: p.connectorStyle,
    connectorFitOffset: p.connectorFitOffset,
    invertDovetails: p.invertDovetails,
  };
}

function xExtent(mesh: { vertices: Float32Array }): number {
  let min = Infinity;
  let max = -Infinity;
  for (let i = 0; i < mesh.vertices.length; i += 3) {
    min = Math.min(min, mesh.vertices[i]);
    max = Math.max(max, mesh.vertices[i]);
  }
  return max - min;
}

function footprintArea(p: ResolvedBaseplateParams): number {
  return (
    (p.width * GRID + p.paddingLeft + p.paddingRight) *
    (p.depth * GRID + p.paddingFront + p.paddingBack)
  );
}

function triangles(p: ResolvedBaseplateParams): number {
  return generateBaseplateDirect(p, () => {}).vertices.length / 9;
}

describe('fit check scenario', () => {
  it('fit check strips keep connector positions of the full baseplate', () => {
    const full = buildFullParams(STORED, 10, 9, GRID, 'end', 'end', 0.4);
    const tiling = computeBaseplateTiling(full, BED, BED);
    expect(tiling.colSizes.length).toBeGreaterThan(1);
    expect(tiling.rowSizes.length).toBeGreaterThan(1);

    const { width, length } = buildFitCheckParts(full, tiling);

    const frontRow: PlatePiece[] = tiling.pieces
      .filter((p) => p.row === 0)
      .sort((a, b) => a.col - b.col)
      .map((p) => ({ label: p.label, params: pieceToBaseplateParams(p, full) }));
    const leftColumn: PlatePiece[] = tiling.pieces
      .filter((p) => p.col === 0)
      .sort((a, b) => a.row - b.row)
      .map((p) => ({ label: p.label, params: pieceToBaseplateParams(p, full) }));

    const checks: [readonly FitCheckPiece[], PlatePiece[], 'x' | 'y', number][] = [
      [width.pieces, frontRow, 'x', full.paddingLeft],
      [length.pieces, leftColumn, 'y', full.paddingFront],
    ];
    for (const [strip, plate, axis, startPadding] of checks) {
      expect(strip.map((p) => p.label)).toEqual(plate.map((p) => p.label));
      const stripSeams = seamsAlong(strip, axis, startPadding);
      const plateSeams = seamsAlong(plate, axis, startPadding);
      expect(stripSeams.map((s) => s.atMm)).toEqual(plateSeams.map((s) => s.atMm));

      const [startSide, endSide]: ['left' | 'front', 'right' | 'back'] =
        axis === 'x' ? ['left', 'right'] : ['front', 'back'];
      for (let i = 0; i < strip.length; i++) {
        const s = strip[i].params;
        const p = plate[i].params;
        expect(connectorKeys(s)).toEqual(connectorKeys(p));
        for (const side of [startSide, endSide]) {
          expect(s.edges?.[side]).toBe(p.edges?.[side]);
        }
      }

      const first = strip[0].params;
      const last = strip[strip.length - 1].params;
      if (axis === 'x') {
        expect(first.paddingLeft).toBe(full.paddingLeft);
        expect(last.paddingRight).toBe(full.paddingRight);
      } else {
        expect(first.paddingFront).toBe(full.paddingFront);
        expect(last.paddingBack).toBe(full.paddingBack);
      }
    }
  });

  it('a strip spans the full drawer width with its edge padding', () => {
    const full = buildFullParams(STORED, 4, 3, GRID, 'end', 'end', 0.4);
    const { width } = buildFitCheckParts(full);
    const fullMesh = generateBaseplateDirect(full, () => {});
    const stripMesh = generateBaseplateDirect(width.pieces[0].params, () => {});
    expect(xExtent(stripMesh)).toBeCloseTo(xExtent(fullMesh), 3);
    expect(xExtent(stripMesh)).toBeCloseTo(4 * GRID + 6 + 9, 3);
  });

  it.each([
    [3, 3],
    [6, 4],
    [2.5, 7],
  ])('the strips of a %sx%s plate are lighter than the plate', (w, d) => {
    const full = buildFullParams(STORED, w, d, GRID, 'end', 'end', 0.4);
    const { width, length } = buildFitCheckParts(full);
    const strips = [...width.pieces, ...length.pieces].map((p) => p.params);

    const stripTriangles = strips.reduce((sum, p) => sum + triangles(p), 0);
    expect(stripTriangles).toBeGreaterThan(0);
    expect(stripTriangles).toBeLessThan(triangles(full));

    const stripArea = strips.reduce((sum, p) => sum + footprintArea(p), 0);
    expect(stripArea).toBeLessThan(footprintArea(full));
  });
});
