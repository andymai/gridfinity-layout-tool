import { OrthographicCamera, PerspectiveCamera } from 'three';
import { describe, expect, it } from 'vitest';
import type { CutBox, CutPlacement } from './cutPlacement';
import { isPastCut } from './isPastCut';

const BODY: CutBox = { min: [-42, -42, 0], max: [42, 42, 21] };
const FRAME = { body: BODY, start: {} };
const CUT: CutPlacement = { axis: 'y', offsetMm: 42, flipped: false };

const at = <C extends PerspectiveCamera | OrthographicCamera>(camera: C, y: number): C => {
  camera.position.set(0, y, 30);
  return camera;
};

describe('isPastCut', () => {
  it('tells a camera before the cut from one behind it', () => {
    expect(isPastCut(at(new PerspectiveCamera(), -100), CUT, FRAME, BODY)).toBe(false);
    expect(isPastCut(at(new PerspectiveCamera(), 20), CUT, FRAME, BODY)).toBe(true);
  });

  it('turns around with the cut', () => {
    const flipped = { ...CUT, flipped: true };
    expect(isPastCut(at(new PerspectiveCamera(), -100), flipped, FRAME, BODY)).toBe(true);
    expect(isPastCut(at(new PerspectiveCamera(), 100), flipped, FRAME, BODY)).toBe(false);
  });

  it('never counts a parallel view, which also shows what is behind its camera', () => {
    expect(isPastCut(at(new OrthographicCamera(), 20), CUT, FRAME, BODY)).toBe(false);
  });
});
