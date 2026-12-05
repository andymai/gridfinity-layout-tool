import { afterEach, describe, expect, it, vi } from 'vitest';
import { logger } from '../logger.js';
import { planMapSvg } from '../agent/index.js';
import { svgPng } from './planImage';

type Plan = Parameters<typeof planMapSvg>[0];
function planMapPng(plan: Plan, draw = svgPng): Promise<string | null> {
  const map = planMapSvg(plan);
  return draw(map.svg, map.width);
}

const bins = (label: string) => [
  { label, x: 0, y: 0, width: 2, depth: 1, layer: 1, color: '#f87171' },
  { label, x: 2, y: 1, width: 1, depth: 1, layer: 1, color: '#fbbf24' },
];

function decode(base64: string | null): { bytes: Buffer; width: number; height: number } {
  if (base64 === null) throw new Error('The map did not draw.');
  const bytes = Buffer.from(base64, 'base64');
  return { bytes, width: bytes.readUInt32BE(16), height: bytes.readUInt32BE(20) };
}

describe('svgPng', () => {
  const warn = vi.spyOn(logger, 'warn').mockImplementation(() => {});

  afterEach(() => {
    warn.mockClear();
    vi.doUnmock('@resvg/resvg-js');
    vi.resetModules();
    vi.unstubAllEnvs();
  });

  it('draws a PNG at four pixels for each unit of the map', async () => {
    const png = decode(await planMapPng({ grid: { width: 5, depth: 2 }, bins: bins('Pens') }));
    expect(png.bytes.subarray(0, 8).toString('hex')).toBe('89504e470d0a1a0a');
    expect([png.width, png.height]).toEqual([496, 256]);
  });

  it('holds the width of a large drawer at 1000 pixels', async () => {
    const png = decode(await planMapPng({ grid: { width: 40, depth: 10 }, bins: bins('Pens') }));
    expect(png.width).toBe(1000);
  });

  // With no font, each label draws as nothing, and the two pictures are the same.
  it('draws the labels with the font that the function ships', async () => {
    const grid = { width: 3, depth: 2 };
    const named = await planMapPng({ grid, bins: bins('Pens') });
    const other = await planMapPng({ grid, bins: bins('Tape') });
    expect(named).not.toBe(other);
    expect(warn).not.toHaveBeenCalled();
    vi.stubEnv('MCP_FONT_DIR', '/no/such/folder');
    const bare = await planMapPng({ grid, bins: bins('Pens') });
    expect(bare).not.toBeNull();
    expect(bare).toBe(await planMapPng({ grid, bins: bins('Tape') }));
    expect(warn).toHaveBeenCalledWith('MCP picture has no font', {
      font: '/no/such/folder/AtkinsonHyperlegible-Regular.ttf',
    });
  });

  it('gives null when the rasterizer does not load', async () => {
    vi.resetModules();
    vi.doMock('@resvg/resvg-js', () => {
      throw new Error('no binary for this platform');
    });
    const fresh = await import('./planImage');
    expect(
      await planMapPng({ grid: { width: 3, depth: 2 }, bins: bins('Pens') }, fresh.svgPng)
    ).toBeNull();
  });
});
