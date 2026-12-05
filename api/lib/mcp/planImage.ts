import fs from 'node:fs';
import path from 'node:path';
import { logger } from '../logger.js';
import { PLAN_MAP_FONT, planMapSvg } from '../agent/index.js';
import type { PlanView } from '../agent/index.js';

const WIDTH_PX_MAX = 1000;
const PX_PER_UNIT = 4;

// vercel.json's includeFiles puts the font in the function at the same path.
const fontFile = (): string =>
  path.join(
    process.env.MCP_FONT_DIR ?? path.join(process.cwd(), 'src', 'shared', 'fonts', 'assets'),
    'AtkinsonHyperlegible-Regular.ttf'
  );

/**
 * An SVG of `width` units as a PNG in base64, at four pixels for each unit and
 * 1000 pixels of width at most. Null when the rasterizer does not load or does
 * not draw, so that a tool still gives its text and its link.
 */
export async function svgPng(svg: string, width: number): Promise<string | null> {
  try {
    const { Resvg } = await import('@resvg/resvg-js');
    const font = fontFile();
    // With no font file the rasterizer draws each label as nothing, and does not throw.
    if (!fs.existsSync(font)) logger.warn('MCP picture has no font', { font });
    const image = new Resvg(svg, {
      background: '#ffffff',
      fitTo: { mode: 'width', value: Math.min(WIDTH_PX_MAX, Math.round(width * PX_PER_UNIT)) },
      font: { fontFiles: [font], loadSystemFonts: false, defaultFontFamily: PLAN_MAP_FONT },
    });
    return Buffer.from(image.render().asPng()).toString('base64');
  } catch (error) {
    logger.warn('MCP picture did not draw', { error: String(error) });
    return null;
  }
}

/** The drawer map of a plan as a PNG in base64, or null: see {@link svgPng}. */
export function planMapPng(plan: Pick<PlanView, 'grid' | 'bins'>): Promise<string | null> {
  const map = planMapSvg(plan);
  return svgPng(map.svg, map.width);
}
