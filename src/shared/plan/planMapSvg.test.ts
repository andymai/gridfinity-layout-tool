import { describe, expect, it } from 'vitest';
import { planMapSvg } from './planMapSvg';

const bin = (label: string, extra: object = {}) => ({
  label,
  x: 0,
  y: 0,
  width: 2,
  depth: 1,
  layer: 1,
  color: '#f87171',
  ...extra,
});

describe('planMapSvg', () => {
  it('draws the drawer, its grid lines, each bin and the front note', () => {
    const { svg } = planMapSvg({
      grid: { width: 3, depth: 2 },
      bins: [bin('Pens'), bin('Tape', { x: 2, y: 1, width: 1 })],
    });
    expect(svg).toContain('viewBox="-8 -2 88 64"');
    expect(svg.match(/<line /g)).toHaveLength(3);
    expect(svg).toContain('<rect x="1" y="25" width="46" height="22" rx="3" fill="#f87171"/>');
    expect(svg).toContain('>Pens</text>');
    expect(svg).toContain('<rect x="49" y="1" width="22" height="22" rx="3" fill="#f87171"/>');
    expect(svg).toContain('>front of the drawer</text>');
  });

  it('gives a narrow drawer room at each side, so that the note is whole', () => {
    const narrow = planMapSvg({ grid: { width: 0.5, depth: 4 }, bins: [] });
    expect([narrow.width, narrow.height]).toEqual([88, 112]);
    expect(narrow.svg).toContain('viewBox="-38 -2 88 112"');
    expect(narrow.svg).toContain('<text x="6" y="106"');
    const wide = planMapSvg({ grid: { width: 10, depth: 2 }, bins: [] });
    expect([wide.width, wide.height]).toEqual([244, 64]);
    expect(wide.svg).toContain('viewBox="-2 -2 244 64"');
  });

  it('escapes a label, so that it cannot add markup', () => {
    const { svg } = planMapSvg({
      grid: { width: 6, depth: 1 },
      bins: [bin('<a href="x">&\'</a>', { width: 6 })],
    });
    expect(svg).toContain('>&#60;a href=&#34;x&#34;&#62;&#38;&#39;&#60;/a&#62;</text>');
    expect(svg).not.toContain('<a ');
  });

  it('draws a bin with no text when its label is in a script that the font does not hold', () => {
    const { svg } = planMapSvg({ grid: { width: 2, depth: 1 }, bins: [bin('ねじ')] });
    expect(svg.match(/<text /g)).toHaveLength(1);
    expect(svg).toContain('fill="#f87171"');
  });

  it('keeps the lines that the font holds, in the middle of the bin', () => {
    const { svg } = planMapSvg({
      grid: { width: 2, depth: 2 },
      bins: [bin('Tape measure ねじ', { depth: 2 })],
    });
    expect(svg).toMatch(/ y="26.8" [^>]*>Tape<\/text><\/g>/);
    expect(svg).not.toContain('measure');
  });

  it('gives two bins different texts when the font holds only a part of one name', () => {
    const { svg } = planMapSvg({
      grid: { width: 4, depth: 2 },
      bins: [bin('Tape measure ねじ', { depth: 2 }), bin('Tape', { x: 2, depth: 2 })],
    });
    expect(svg).toContain('>Tape meas…</text>');
    expect(svg).toContain('>Tape</text>');
  });

  it('writes a long label on two lines in a bin that is deep enough for them', () => {
    const { svg } = planMapSvg({
      grid: { width: 2, depth: 2 },
      bins: [bin('Tape measure', { depth: 2 })],
    });
    expect(svg).toMatch(/ y="21.8" [^>]*>Tape<\/text><text [^>]* y="31.8" [^>]*>measure<\/text>/);
  });

  it('draws a neutral fill for a color that is not a hex value', () => {
    const { svg } = planMapSvg({
      grid: { width: 2, depth: 1 },
      bins: [bin('Pens', { color: 'red" onload="x' })],
    });
    expect(svg).not.toContain('onload');
    expect(svg).toContain('rx="3" fill="#d4d4d8"/>');
  });

  it('outlines a bin on an upper layer and draws it after the bins below', () => {
    const { svg } = planMapSvg({
      grid: { width: 2, depth: 1 },
      bins: [bin('Top', { layer: 2, width: 1, color: '#fbbf24' }), bin('Base')],
    });
    expect(svg.indexOf('#f87171')).toBeLessThan(svg.indexOf('#fbbf24'));
    expect(svg).toContain('fill="#fbbf24" stroke="#27272a" stroke-width="1"/>');
  });
});

describe('a custom shape in the drawer map SVG', () => {
  it('draws the shape as a path, with a gap to the bins next to it', () => {
    const cellMask = {
      cols: 4,
      rows: 4,
      cells: [1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 0, 0, 1, 1, 0, 0] as (0 | 1)[],
    };
    const { svg } = planMapSvg({
      grid: { width: 2, depth: 2 },
      bins: [{ label: 'L', x: 0, y: 0, width: 2, depth: 2, layer: 1, color: '#3b82f6', cellMask }],
    });
    expect(svg).toMatch(/<path d="M[^"]+" fill="#3b82f6" stroke="[^"]+" stroke-width="2"/);
    expect(svg).not.toContain('<rect x="1"');
  });
});
