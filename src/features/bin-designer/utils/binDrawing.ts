import { assembledHeight } from '@/shared/printSettings/assembledHeight';
import { GRIDFINITY_SPEC } from '@/shared/printSettings/gridfinityGeometry';
import { cutoutOutlineRing } from '@/shared/utils/cutoutOutline';
import type { BinParams } from '../types';
import { binDimensions, cutoutInterior } from './binDimensions';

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

const n = (value: number): number => Math.round(value * 100) / 100;
const mm = (value: number): string => String(Math.round(value * 10) / 10);

/**
 * A plan view and a front view of a bin, drawn from its settings with no 3D
 * kernel. It shows the sizes, the compartments and the pockets of a solid
 * bin. It leaves out what only the model has: wall features, tilted dividers
 * and the profile of the feet and the lip.
 */
export function binDrawingSvg(params: BinParams): BinDrawing {
  const { outerW, outerD, floorZ } = binDimensions(params);
  const interior = cutoutInterior(params);
  const standing = assembledHeight(params).totalMm;
  const radius = GRIDFINITY_SPEC.BOX_CORNER_RADIUS;
  const font = Math.min(10, Math.max(4, outerW / 14));
  const gap = font * 2.5;
  const row = font * 2;
  const tall = Math.max(outerD, standing);
  const top = { x: gap, y: gap + row + tall - outerD };
  const front = { x: top.x + outerW + gap, y: top.y + outerD - standing };
  const width = front.x + outerW + gap;
  const height = gap + row + tall + row + gap;

  const cavityX = top.x + (outerW - interior.innerW) / 2 + interior.offsetX;
  const cavityBottom = top.y + (outerD + interior.innerD) / 2 - interior.offsetY;
  const solid = params.base.solid;
  const parts: string[] = [
    `<rect x="${n(top.x)}" y="${n(top.y)}" width="${n(outerW)}" height="${n(outerD)}" rx="${radius}" fill="${BODY}" stroke="${LINE}"/>`,
  ];
  if (solid) {
    for (const cutout of params.cutouts) {
      if (cutout.hidden === true) continue;
      const ring = cutoutOutlineRing(cutout);
      if (ring === null) continue;
      const points = ring.map(([x, y]) => `${n(cavityX + x)},${n(cavityBottom - y)}`).join(' ');
      parts.push(
        `<polygon points="${points}" fill="${CAVITY}" stroke="${LINE}" stroke-width="0.5"/>`
      );
    }
  } else {
    const { cols, rows, cells, thickness } = params.compartments;
    const cellW = interior.innerW / cols;
    const cellD = interior.innerD / rows;
    const cavityTop = cavityBottom - interior.innerD;
    parts.push(
      `<rect x="${n(cavityX)}" y="${n(cavityTop)}" width="${n(interior.innerW)}" height="${n(interior.innerD)}" rx="${n(Math.max(0, radius - params.wallThickness))}" fill="${CAVITY}" stroke="${LINE}" stroke-width="0.5"/>`
    );
    const walls: string[] = [];
    // Row 0 of the cells is the front row of the bin, at the bottom of the plan view.
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const id = cells[r * cols + c];
        const x = cavityX + (c + 1) * cellW;
        const y = cavityBottom - (r + 1) * cellD;
        if (c + 1 < cols && cells[r * cols + c + 1] !== id) {
          walls.push(`<line x1="${n(x)}" x2="${n(x)}" y1="${n(y)}" y2="${n(y + cellD)}"/>`);
        }
        if (r + 1 < rows && cells[(r + 1) * cols + c] !== id) {
          walls.push(`<line x1="${n(x - cellW)}" x2="${n(x)}" y1="${n(y)}" y2="${n(y)}"/>`);
        }
      }
    }
    if (walls.length > 0) {
      parts.push(`<g stroke="${LINE}" stroke-width="${n(thickness)}">${walls.join('')}</g>`);
    }
  }

  const ground = front.y + standing;
  parts.push(
    `<rect x="${n(front.x)}" y="${n(front.y)}" width="${n(outerW)}" height="${n(standing)}" rx="1" fill="${BODY}" stroke="${LINE}"/>`
  );
  if (floorZ > 0) {
    parts.push(
      `<line x1="${n(front.x)}" x2="${n(front.x + outerW)}" y1="${n(ground - floorZ)}" y2="${n(ground - floorZ)}" stroke="${LINE}" stroke-width="0.5"/>`
    );
  }
  if (params.base.stackingLip) {
    const lip = front.y + GRIDFINITY_SPEC.LIP_HEIGHT;
    parts.push(
      `<line x1="${n(front.x)}" x2="${n(front.x + outerW)}" y1="${n(lip)}" y2="${n(lip)}" stroke="${LINE}" stroke-width="0.5" stroke-dasharray="2 1.5"/>`
    );
  }

  const label = (x: number, y: number, text: string): string =>
    `<text x="${n(x)}" y="${n(y)}">${text}</text>`;
  const under = top.y + outerD + row * 0.8;
  const texts = [
    label(top.x + outerW / 2, top.y - font * 0.7, 'top'),
    label(front.x + outerW / 2, front.y - font * 0.7, 'front'),
    label(top.x + outerW / 2, under, `${mm(outerW)} x ${mm(outerD)} mm`),
    label(front.x + outerW / 2, under, `${mm(outerW)} x ${mm(standing)} mm tall`),
  ];
  const svg = [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${n(width)} ${n(height)}" font-family="Atkinson Hyperlegible" font-size="${n(font)}" text-anchor="middle">`,
    ...parts,
    `<g fill="${NOTE}">${texts.join('')}</g>`,
    '</svg>',
  ].join('');
  return { svg, width: n(width), height: n(height) };
}
