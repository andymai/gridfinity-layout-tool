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
    const svg = planMapSvg({
      grid: { width: 3, depth: 2 },
      bins: [bin('Pens'), bin('Tape', { x: 2, y: 1, width: 1 })],
    });
    expect(svg).toMatch(/^<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg" viewBox="-2 -2 76 64"/);
    expect(svg.match(/<line /g)).toHaveLength(3);
    expect(svg).toContain('<rect x="1" y="25" width="46" height="22" rx="3" fill="#f87171"/>');
    expect(svg).toContain('>Pens</text>');
    expect(svg).toContain('<rect x="49" y="1" width="22" height="22" rx="3" fill="#f87171"/>');
    expect(svg).toContain('>front of the drawer</text>');
  });

  it('escapes a label, so that it cannot add markup', () => {
    const svg = planMapSvg({
      grid: { width: 6, depth: 1 },
      bins: [bin('<a href="x">&\'</a>', { width: 6 })],
    });
    expect(svg).toContain('>&#60;a href=&#34;x&#34;&#62;&#38;&#39;&#60;/a&#62;</text>');
    expect(svg).not.toContain('<a ');
  });

  it('draws a bin with no text when its label is in a script that the font does not hold', () => {
    const svg = planMapSvg({ grid: { width: 2, depth: 1 }, bins: [bin('ねじ')] });
    expect(svg.match(/<text /g)).toHaveLength(1);
    expect(svg).toContain('fill="#f87171"');
  });

  it('draws a neutral fill for a color that is not a hex value', () => {
    const svg = planMapSvg({
      grid: { width: 2, depth: 1 },
      bins: [bin('Pens', { color: 'red" onload="x' })],
    });
    expect(svg).not.toContain('onload');
    expect(svg).toContain('rx="3" fill="#d4d4d8"/>');
  });

  it('outlines a bin on an upper layer and draws it after the bins below', () => {
    const svg = planMapSvg({
      grid: { width: 2, depth: 1 },
      bins: [bin('Top', { layer: 2, width: 1, color: '#fbbf24' }), bin('Base')],
    });
    expect(svg.indexOf('#f87171')).toBeLessThan(svg.indexOf('#fbbf24'));
    expect(svg).toContain('fill="#fbbf24" stroke="#27272a" stroke-width="1"/>');
  });
});
