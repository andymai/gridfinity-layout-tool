import { FONT, planMapView } from './planMapView';
import type { PlanMapSource } from './planMapView';

export const PLAN_MAP_FONT = 'Atkinson Hyperlegible';

const SURFACE = '#f4f4f5';
const LINE = '#d4d4d8';
const NOTE = '#52525b';
const UPPER_LINE = '#27272a';
const NOTE_HEIGHT = 12;
const NOTE_TEXT = 'front of the drawer';
const NOTE_WIDTH = Math.ceil(NOTE_TEXT.length * FONT * 0.55);

// The font of the picture holds Latin letters. A label in another script would draw as empty boxes.
const DRAWABLE = /^[ -ɏ…]*$/;

const escapeXml = (text: string): string =>
  text.replace(/[&<>"']/g, (char) => `&#${char.charCodeAt(0)};`);

const safeColor = (color: string): string => (/^#[0-9a-f]{6}$/i.test(color) ? color : LINE);

export interface PlanMapSvg {
  readonly svg: string;
  /** The size of the view box, in map units. */
  readonly width: number;
  readonly height: number;
}

/** The drawer map as a standalone SVG: the drawer from above, with its front at the bottom. */
export function planMapSvg(plan: PlanMapSource): PlanMapSvg {
  const map = planMapView(plan, (line) => DRAWABLE.test(line));
  // A narrow drawer gets room at each side, so that the note under it is whole.
  const inner = Math.max(map.width, NOTE_WIDTH);
  const left = (inner - map.width) / 2;
  const width = inner + 4;
  const height = map.height + NOTE_HEIGHT + 4;
  const lines = [
    ...map.columns.map((x) => `<line x1="${x}" x2="${x}" y1="0" y2="${map.height}"/>`),
    ...map.rows.map((y) => `<line x1="0" x2="${map.width}" y1="${y}" y2="${y}"/>`),
  ];
  const bins = map.bins.map((bin) => {
    const fill = safeColor(bin.color);
    const text = bin.lines
      .map(
        (line) =>
          `<text x="${bin.cx}" y="${line.y + FONT * 0.35}" fill="${bin.textColor}" stroke="${fill}" stroke-width="2" paint-order="stroke">${escapeXml(line.text)}</text>`
      )
      .join('');
    const outline = bin.upper ? ` stroke="${UPPER_LINE}" stroke-width="1"` : '';
    const body =
      bin.shape === undefined
        ? `<rect x="${bin.x + 1}" y="${bin.y + 1}" width="${bin.w - 2}" height="${bin.h - 2}" rx="3" fill="${fill}"${outline}/>`
        : `<path d="${bin.shape}" fill="${fill}"${outline || ` stroke="${SURFACE}" stroke-width="2"`} stroke-linejoin="round"/>`;
    return `<g>${body}${text}</g>`;
  });
  const svg = [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${-2 - left} -2 ${width} ${height}" font-family="${PLAN_MAP_FONT}" font-size="${FONT}" text-anchor="middle">`,
    `<rect width="${map.width}" height="${map.height}" rx="3" fill="${SURFACE}" stroke="${LINE}"/>`,
    `<g stroke="${LINE}" stroke-width="0.5">${lines.join('')}</g>`,
    ...bins,
    `<text x="${map.width / 2}" y="${map.height + NOTE_HEIGHT - 2}" fill="${NOTE}">${NOTE_TEXT}</text>`,
    '</svg>',
  ].join('');
  return { svg, width, height };
}
