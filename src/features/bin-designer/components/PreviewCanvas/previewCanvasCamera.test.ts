import { describe, it, expect } from 'vitest';
import { FRAME_FILL } from '@/shared/utils/cameraPresets';
import { framingCenter, framingDistance } from './previewCanvasCamera';

const BOX = { min: [-40, -20, 0], max: [40, 60, 30] } as const;

describe('previewCanvasCamera framing math', () => {
  it("fills the frame with the box's bounding sphere", () => {
    const distance = framingDistance(BOX, 45);
    const radius = Math.hypot(40, 40, 15);
    expect(radius / distance).toBeCloseTo(Math.sin(Math.PI / 8) * FRAME_FILL, 10);
  });

  it('aims at the middle of a box that is off the origin', () => {
    expect(framingCenter(BOX).toArray()).toEqual([0, 20, 15]);
  });
});
