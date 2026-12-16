import { describe, expect, it } from 'vitest';
import { FRAME_FILL, sphereFramingDistance } from '@/shared/utils/cameraPresets';

describe('sphereFramingDistance', () => {
  it.each([20, 45, 75])('lets a sphere fill the frame at a %i degree view', (fov) => {
    const radius = 60;
    const distance = sphereFramingDistance(radius, fov);
    expect(radius / distance).toBeCloseTo(Math.sin((fov * Math.PI) / 360) * FRAME_FILL, 10);
  });

  it('stands further back for a narrower view', () => {
    expect(sphereFramingDistance(60, 30)).toBeGreaterThan(sphereFramingDistance(60, 60));
  });
});
