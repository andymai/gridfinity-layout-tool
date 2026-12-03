import { describe, it, expect } from 'vitest';
import * as THREE from 'three';
import { OPENING_COLOR, RENDER_ORDER } from './constants';
import { openingLine } from './openingLine';

const ring = [
  { x: 0, y: 0 },
  { x: 10, y: 0 },
  { x: 10, y: 20 },
  { x: 0, y: 20 },
];

describe('openingLine', () => {
  it('closes the ring back on its first point', () => {
    const position = openingLine(ring).geometry.getAttribute('position');
    expect(position.count).toBe(5);
    expect([position.getX(4), position.getY(4)]).toEqual([0, 0]);
  });

  // Without line distances a dashed material draws a solid line.
  it('measures the line so the dashes show', () => {
    const line = openingLine(ring);
    expect(line.material).toBeInstanceOf(THREE.LineDashedMaterial);
    const distances = line.geometry.getAttribute('lineDistance');
    expect(distances.getX(4)).toBeCloseTo(60, 6);
  });

  it('draws in slate over the shapes and under the off-board frames', () => {
    const line = openingLine(ring);
    expect((line.material as THREE.LineDashedMaterial).color.getHexString()).toBe(
      OPENING_COLOR.slice(1)
    );
    expect(line.renderOrder).toBe(RENDER_ORDER.OPENING);
    expect(RENDER_ORDER.OPENING).toBeGreaterThan(RENDER_ORDER.GROUP_STROKE);
    expect(RENDER_ORDER.OPENING).toBeLessThan(RENDER_ORDER.OFF_BOARD);
  });
});
