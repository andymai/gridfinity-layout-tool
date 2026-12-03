import { describe, it, expect } from 'vitest';
import * as THREE from 'three';
import type { AlignmentGuide } from '../geometry';
import { RENDER_ORDER } from './constants';
import { NEAR_OPACITY, disposeGuideLines, gapChips, smartGuideLines } from './smartGuideLines';

const near: AlignmentGuide = { axis: 'x', position: 30, state: 'near' };
const aligned: AlignmentGuide = { axis: 'y', position: 40, state: 'aligned' };
const gap: AlignmentGuide = { axis: 'x', state: 'gap', from: 20, to: 35, at: 15 };

const ends = (line: THREE.LineSegments): number[][] => {
  const p = line.geometry.getAttribute('position');
  return Array.from({ length: p.count }, (_, i) => [p.getX(i), p.getY(i)]);
};

describe('smartGuideLines', () => {
  it('draws nothing without guides', () => {
    expect(smartGuideLines([], 100, 80, 1)).toEqual([]);
  });

  it('draws a near guide as a faint dashed line across the board', () => {
    const [line] = smartGuideLines([near], 100, 80, 1);
    const material = line.material as THREE.LineDashedMaterial;
    expect(material).toBeInstanceOf(THREE.LineDashedMaterial);
    expect(material.opacity).toBe(NEAR_OPACITY);
    expect(ends(line)).toEqual([
      [30, 0],
      [30, 80],
    ]);
    // Without line distances a dashed material draws a solid line.
    expect(line.geometry.getAttribute('lineDistance').getX(1)).toBeCloseTo(80, 6);
  });

  it('keeps the dashes the same size on screen at any zoom', () => {
    const dashAt = (zoom: number) =>
      (smartGuideLines([near], 100, 80, zoom)[0].material as THREE.LineDashedMaterial).dashSize;
    expect(dashAt(2) * 2).toBeCloseTo(dashAt(4) * 4, 9);
  });

  it('draws an aligned guide solid, with a circle at each end', () => {
    const [line, circles] = smartGuideLines([aligned], 100, 80, 1);
    expect(line.material).toBeInstanceOf(THREE.LineBasicMaterial);
    expect((line.material as THREE.LineBasicMaterial).transparent).toBe(false);
    expect(ends(line)).toEqual([
      [0, 40],
      [100, 40],
    ]);
    const points = ends(circles);
    const radius = (cx: number, cy: number) =>
      points.filter(([x]) => Math.abs(x - cx) < 10).map(([x, y]) => Math.hypot(x - cx, y - cy));
    for (const r of [...radius(0, 40), ...radius(100, 40)]) expect(r).toBeCloseTo(3, 5);
  });

  it('draws both kinds over the shapes', () => {
    const lines = smartGuideLines([near, aligned], 100, 80, 1);
    expect(lines).toHaveLength(3);
    for (const line of lines) expect(line.renderOrder).toBe(RENDER_ORDER.SMART_GUIDES);
  });

  it('draws an equal gap as a solid bracket with a tick at each end', () => {
    const [bracket] = smartGuideLines([gap], 100, 80, 2);
    expect(bracket.material).toBeInstanceOf(THREE.LineBasicMaterial);
    expect(bracket.renderOrder).toBe(RENDER_ORDER.SMART_GUIDES);
    // At zoom 2, ticks reach 4 px (2 mm) each way and sit 2 px (1 mm) inside the space.
    expect(ends(bracket)).toEqual([
      [21, 15],
      [34, 15],
      [21, 13],
      [21, 17],
      [34, 13],
      [34, 17],
    ]);
  });

  it('keeps a bracket inside a space smaller than its inset at a low zoom', () => {
    // At zoom 0.5 the 2 px inset is 4 mm, more than half of this 3 mm space.
    const small: AlignmentGuide = { axis: 'x', state: 'gap', from: 20, to: 23, at: 15 };
    const [bracket] = smartGuideLines([small], 100, 80, 0.5);
    const [[start], [end]] = ends(bracket);
    expect(start).toBeGreaterThan(20);
    expect(end).toBeLessThan(23);
    expect(start).toBeLessThan(end);
  });

  it('frees a shared material once', () => {
    const lines = smartGuideLines([aligned], 100, 80, 1);
    let freed = 0;
    const shared = lines[0].material as THREE.Material;
    expect(lines[1].material).toBe(shared);
    shared.addEventListener('dispose', () => freed++);
    disposeGuideLines(lines);
    expect(freed).toBe(1);
  });
});

describe('gapChips', () => {
  it('labels a gap along X with its size, above the middle of its bracket', () => {
    // 8 px past the line at zoom 2 is 4 mm.
    expect(gapChips([near, gap], 2)).toEqual([
      { key: 'x:20.000:35.000:15.000', text: '15.0mm', at: [27.5, 19], side: 'above' },
    ]);
  });

  it('labels a gap along Y to the right of its bracket', () => {
    const along: AlignmentGuide = { axis: 'y', state: 'gap', from: 10, to: 22.5, at: 50 };
    expect(gapChips([along], 4)).toEqual([
      { key: 'y:10.000:22.500:50.000', text: '12.5mm', at: [52, 16.25], side: 'right' },
    ]);
  });

  it('gives equal gaps either side of a tenth one label', () => {
    const below: AlignmentGuide = { axis: 'x', state: 'gap', from: 0, to: 15.5496, at: 0 };
    const above: AlignmentGuide = { axis: 'x', state: 'gap', from: 30, to: 45.5505, at: 0 };
    const [first, second] = gapChips([below, above], 1).map((chip) => chip.text);
    expect(second).toBe(first);
  });

  it('keys gaps with the same span in two lanes apart', () => {
    const lane = (at: number): AlignmentGuide => ({
      axis: 'x',
      state: 'gap',
      from: 20,
      to: 30,
      at,
    });
    const keys = gapChips([lane(12.5), lane(24.5)], 1).map((chip) => chip.key);
    expect(new Set(keys).size).toBe(2);
  });

  it('rounds a size to tenths once', () => {
    const gap: AlignmentGuide = { axis: 'x', state: 'gap', from: 0, to: 10.049, at: 0 };
    expect(gapChips([gap], 1)[0].text).toBe('10.0mm');
  });

  it('gives the same label to equal gaps that float subtraction leaves a hair apart', () => {
    // 45.55 - 30 is 15.549999999999997, and 15.55 - 0 is a hair over 15.55.
    const centred: AlignmentGuide = { axis: 'x', state: 'gap', from: 30, to: 45.55, at: 0 };
    const wall: AlignmentGuide = { axis: 'x', state: 'gap', from: 0, to: 15.55, at: 0 };
    expect(gapChips([centred, wall], 1).map((chip) => chip.text)).toEqual(['15.6mm', '15.6mm']);
  });
});
