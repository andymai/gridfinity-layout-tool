import { describe, it, expect } from 'vitest';
import * as THREE from 'three';
import type { AlignmentGuide } from '../geometry';
import { RENDER_ORDER } from './constants';
import { NEAR_OPACITY, disposeGuideLines, smartGuideLines } from './smartGuideLines';

const near: AlignmentGuide = { axis: 'x', position: 30, state: 'near' };
const aligned: AlignmentGuide = { axis: 'y', position: 40, state: 'aligned' };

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
