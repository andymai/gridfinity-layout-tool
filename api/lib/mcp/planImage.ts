import path from 'node:path';
import { logger } from '../logger.js';
import { planMapSvg } from '../agent/index.js';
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
 * The drawer map of a plan as a PNG in base64. Null when the rasterizer does
 * not load or does not draw, so that the tool still gives its text and its link.
 */
export async function planMapPng(plan: Pick<PlanView, 'grid' | 'bins'>): Promise<string | null> {
  try {
    const { Resvg } = await import('@resvg/resvg-js');
    const svg = planMapSvg(plan);
    const viewWidth = Number(/viewBox="\S+ \S+ (\S+) /.exec(svg)?.[1] ?? 0);
    const image = new Resvg(svg, {
      background: '#ffffff',
      fitTo: { mode: 'width', value: Math.min(WIDTH_PX_MAX, Math.round(viewWidth * PX_PER_UNIT)) },
      font: {
        fontFiles: [fontFile()],
        loadSystemFonts: false,
        defaultFontFamily: 'Atkinson Hyperlegible',
      },
    });
    return Buffer.from(image.render().asPng()).toString('base64');
  } catch (error) {
    logger.warn('MCP plan map did not draw', { error: String(error) });
    return null;
  }
}
