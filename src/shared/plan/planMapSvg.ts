import { FONT, planMapView } from './planMapView';
import type { PlanMapSource } from './planMapView';

export const PLAN_MAP_FONT = 'Atkinson Hyperlegible';

const SURFACE = '#f4f4f5';
const LINE = '#d4d4d8';
const NOTE = '#52525b';
const UPPER_LINE = '#27272a';
const NOTE_HEIGHT = 12;

// The font of the picture holds Latin letters. A label in another script would draw as empty boxes.
const DRAWABLE = /^[ -ɏ…]*$/;

const escapeXml = (text: string): string =>
  text.replace(/[&<>"']/g, (char) => `&#${char.charCodeAt(0)};`);

const safeColor = (color: string): string => (/^#[0-9a-f]{6}$/i.test(color) ? color : LINE);

/** The drawer map as a standalone SVG: the drawer from above, with its front at the bottom. */
export function planMapSvg(plan: PlanMapSource): string {
  const map = planMapView(plan);
  const height = map.height + NOTE_HEIGHT;
  const lines = [
    ...map.columns.map((x) => `<line x1="${x}" x2="${x}" y1="0" y2="${map.height}"/>`),
    ...map.rows.map((y) => `<line x1="0" x2="${map.width}" y1="${y}" y2="${y}"/>`),
  ];
  const bins = map.bins.map((bin) => {
    const fill = safeColor(bin.color);
    const text =
      bin.text !== '' && DRAWABLE.test(bin.text)
        ? `<text x="${bin.x + bin.w / 2}" y="${bin.y + bin.h / 2 + FONT * 0.35}" fill="${bin.textColor}" stroke="${fill}" stroke-width="2" paint-order="stroke">${escapeXml(bin.text)}</text>`
        : '';
    // A bin on an upper layer gets an outline, which sets it apart from the bin under it.
    const outline = bin.upper ? ` stroke="${UPPER_LINE}" stroke-width="1"` : '';
    return `<g><rect x="${bin.x + 1}" y="${bin.y + 1}" width="${bin.w - 2}" height="${bin.h - 2}" rx="3" fill="${fill}"${outline}/>${text}</g>`;
  });
  return [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="-2 -2 ${map.width + 4} ${height + 4}" font-family="${PLAN_MAP_FONT}" font-size="${FONT}" text-anchor="middle">`,
    `<rect width="${map.width}" height="${map.height}" rx="3" fill="${SURFACE}" stroke="${LINE}"/>`,
    `<g stroke="${LINE}" stroke-width="0.5">${lines.join('')}</g>`,
    ...bins,
    `<text x="${map.width / 2}" y="${map.height + NOTE_HEIGHT - 2}" fill="${NOTE}">front of the drawer</text>`,
    '</svg>',
  ].join('');
}
