import { assembledHeight } from '@/shared/printSettings/assembledHeight';
import { GRIDFINITY_SPEC } from '@/shared/printSettings/gridfinityGeometry';
import { expandCutoutArray, expandCutoutGroup } from '@/shared/utils/cutoutArray';
import { planCutoutCuts } from '@/shared/utils/cutoutCutPlan';
import type { OutlineRing } from '@/shared/utils/cutoutOutline';
import { applyGroupOp, cutoutToPolygon } from '../components/panel/CutoutsSection/booleanGeometry';
import type { BinParams, Cutout, GroupOp } from '../types';
import {
  binDimensions,
  cutoutInterior,
  expandInteriorForOverhang,
} from '@/shared/utils/binDimensions';
import { spendWork } from '@/shared/utils/workBudget';
import { buildOverrideLookup, findPairAwareRuns, overrideKey } from './compartments';

export interface BinDrawing {
  readonly svg: string;
  /** The size of the view box, in mm of the bin. */
  readonly width: number;
  readonly height: number;
}

const BODY = '#d4d4d8';
const CAVITY = '#fafafa';
const LINE = '#3f3f46';
const NOTE = '#52525b';

const DRAWN_POINT_WORK = 200;

const n = (value: number): number => Math.round(value * 100) / 100;
const mm = (value: number): string => String(Math.round(value * 10) / 10);

function groupResult(members: readonly Cutout[], op: GroupOp): readonly OutlineRing[][] | null {
  try {
    return applyGroupOp(members, op) ?? [];
  } catch {
    return null;
  }
}

/**
 * A plan view and a front view of a bin, drawn from its settings with no 3D
 * kernel. It shows the sizes, the compartments and the pockets of a solid
 * bin. It leaves out what only the model has: wall features, the lean and the
 * taper of a wall, a lid, and the profile of the feet and the lip.
 */
export function binDrawingSvg(params: BinParams): BinDrawing {
  const { outerW, outerD, floorZ } = binDimensions(params);
  const interior = cutoutInterior(params);
  const rim = expandInteriorForOverhang(outerW, outerD, params.overhang, params.cellMask);
  const bands = assembledHeight(params).segments;
  const band = (kind: 'bin' | 'stackingLip'): number =>
    bands.find((segment) => segment.kind === kind)?.mm ?? 0;
  const lip = band('stackingLip');
  const standing = band('bin') + lip;
  const flared = rim.innerW - outerW > 0.01 || rim.innerD - outerD > 0.01;
  const radius = GRIDFINITY_SPEC.BOX_CORNER_RADIUS;
  const font = Math.min(10, Math.max(4, rim.innerW / 14));
  const gap = font * 2.5;
  const row = font * 2;
  const tall = Math.max(rim.innerD, standing);
  const top = { x: gap, y: gap + row + tall - rim.innerD };
  const front = { x: top.x + rim.innerW + gap, y: top.y + rim.innerD - standing };
  const width = front.x + rim.innerW + gap;
  const height = gap + row + tall + row + gap;
  // The rim sits off the centre of the feet when the overhang differs between two sides.
  const footX = top.x + rim.innerW / 2 - rim.offsetX - outerW / 2;
  const footY = top.y + rim.innerD / 2 + rim.offsetY - outerD / 2;

  const cavityX = footX + (outerW - interior.innerW) / 2 + interior.offsetX;
  const cavityBottom = footY + (outerD + interior.innerD) / 2 - interior.offsetY;
  const parts: string[] = [
    `<rect x="${n(top.x)}" y="${n(top.y)}" width="${n(rim.innerW)}" height="${n(rim.innerD)}" rx="${radius}" fill="${BODY}" stroke="${LINE}"/>`,
  ];
  if (params.base.solid) {
    const shape = (rings: readonly OutlineRing[], fill: string): string => {
      spendWork(rings.reduce((sum, ring) => sum + ring.length, 0) * DRAWN_POINT_WORK);
      const d = rings
        .map(
          (ring) =>
            `M${ring.map(([x, y]) => `${n(cavityX + x)},${n(cavityBottom - y)}`).join('L')}Z`
        )
        .join('');
      return `<path d="${d}" fill="${fill}" fill-rule="evenodd" stroke="${LINE}" stroke-width="0.5"/>`;
    };
    for (const unit of planCutoutCuts(params.cutouts, params, { through: false })) {
      if (unit.kind === 'single') {
        for (const copy of expandCutoutArray(unit.cutout)) {
          const pocket = cutoutToPolygon(copy);
          if (pocket !== null) parts.push(shape(pocket, CAVITY));
        }
        continue;
      }
      for (const copy of expandCutoutGroup(unit.members)) {
        const result = groupResult(copy, unit.op);
        if (result !== null) {
          parts.push(...result.map((pocket) => shape(pocket, CAVITY)));
          continue;
        }
        // The clipper throws on some near-coincident edges. An outline with no fill shows where
        // the group is, and does not show a result that the drawing does not have.
        for (const member of copy) {
          const outline = cutoutToPolygon(member);
          if (outline !== null) parts.push(shape(outline, 'none'));
        }
      }
    }
  } else {
    const { cols, rows, cells, thickness } = params.compartments;
    const cellW = interior.innerW / cols;
    const cellD = interior.innerD / rows;
    const moved = buildOverrideLookup(params.compartments.dividerOverrides);
    const pair = (a: number, b: number): string | null => (a === b ? null : overrideKey(a, b));
    parts.push(
      `<rect x="${n(cavityX)}" y="${n(cavityBottom - interior.innerD)}" width="${n(interior.innerW)}" height="${n(interior.innerD)}" rx="${n(Math.max(0, radius - params.wallThickness))}" fill="${CAVITY}" stroke="${LINE}" stroke-width="0.5"/>`
    );
    const walls: string[] = [];
    const wall = (x1: number, y1: number, x2: number, y2: number): void => {
      walls.push(
        `<line x1="${n(cavityX + x1)}" x2="${n(cavityX + x2)}" y1="${n(cavityBottom - y1)}" y2="${n(cavityBottom - y2)}"/>`
      );
    };
    // Row 0 of the cells is the front row of the bin, at the bottom of the plan view.
    for (let c = 0; c + 1 < cols; c++) {
      const x = (c + 1) * cellW;
      const runs = findPairAwareRuns(rows, (r) =>
        pair(cells[r * cols + c], cells[r * cols + c + 1])
      );
      for (const run of runs) {
        const shift = moved.get(run.pairKey);
        wall(
          x + (shift?.offsetStart ?? 0),
          run.start * cellD,
          x + (shift?.offsetEnd ?? 0),
          run.end * cellD
        );
      }
    }
    for (let r = 0; r + 1 < rows; r++) {
      const y = (r + 1) * cellD;
      const runs = findPairAwareRuns(cols, (c) =>
        pair(cells[r * cols + c], cells[(r + 1) * cols + c])
      );
      for (const run of runs) {
        const shift = moved.get(run.pairKey);
        wall(
          run.start * cellW,
          y + (shift?.offsetStart ?? 0),
          run.end * cellW,
          y + (shift?.offsetEnd ?? 0)
        );
      }
    }
    if (walls.length > 0) {
      parts.push(`<g stroke="${LINE}" stroke-width="${n(thickness)}">${walls.join('')}</g>`);
    }
  }

  if (flared) {
    parts.push(
      `<rect x="${n(footX)}" y="${n(footY)}" width="${n(outerW)}" height="${n(outerD)}" rx="${radius}" fill="none" stroke="${LINE}" stroke-width="0.5" stroke-dasharray="2 1.5"/>`
    );
  }

  const ground = front.y + standing;
  const frontFootX = front.x + rim.innerW / 2 - rim.offsetX - outerW / 2;
  if (flared && floorZ > 0) {
    parts.push(
      `<rect x="${n(frontFootX)}" y="${n(ground - floorZ)}" width="${n(outerW)}" height="${n(floorZ)}" fill="${BODY}" stroke="${LINE}"/>`,
      `<rect x="${n(front.x)}" y="${n(front.y)}" width="${n(rim.innerW)}" height="${n(standing - floorZ)}" rx="1" fill="${BODY}" stroke="${LINE}"/>`
    );
  } else {
    parts.push(
      `<rect x="${n(front.x)}" y="${n(front.y)}" width="${n(rim.innerW)}" height="${n(standing)}" rx="1" fill="${BODY}" stroke="${LINE}"/>`
    );
    if (floorZ > 0) {
      parts.push(
        `<line x1="${n(front.x)}" x2="${n(front.x + rim.innerW)}" y1="${n(ground - floorZ)}" y2="${n(ground - floorZ)}" stroke="${LINE}" stroke-width="0.5"/>`
      );
    }
  }
  if (lip > 0) {
    parts.push(
      `<line x1="${n(front.x)}" x2="${n(front.x + rim.innerW)}" y1="${n(front.y + lip)}" y2="${n(front.y + lip)}" stroke="${LINE}" stroke-width="0.5" stroke-dasharray="2 1.5"/>`
    );
  }

  const label = (x: number, y: number, text: string): string =>
    `<text x="${n(x)}" y="${n(y)}">${text}</text>`;
  const under = top.y + rim.innerD + row * 0.8;
  const texts = [
    label(top.x + rim.innerW / 2, top.y - font * 0.7, 'top'),
    label(front.x + rim.innerW / 2, front.y - font * 0.7, 'front'),
    label(top.x + rim.innerW / 2, under, `${mm(rim.innerW)} x ${mm(rim.innerD)} mm`),
    label(front.x + rim.innerW / 2, under, `${mm(rim.innerW)} x ${mm(standing)} mm tall`),
  ];
  const svg = [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${n(width)} ${n(height)}" font-family="Atkinson Hyperlegible" font-size="${n(font)}" text-anchor="middle">`,
    ...parts,
    `<g fill="${NOTE}">${texts.join('')}</g>`,
    '</svg>',
  ].join('');
  return { svg, width: n(width), height: n(height) };
}
