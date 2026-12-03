import { describe, it, expect } from 'vitest';
import { RENDER_ORDER } from './constants';
import { SurfaceOpenings3D } from './SurfaceOpenings3D';

describe('SurfaceOpenings3D', () => {
  it('exports a function', () => {
    expect(typeof SurfaceOpenings3D).toBe('function');
  });

  it('draws over the shapes, because the opening reaches past them', () => {
    expect(RENDER_ORDER.OPENING).toBeGreaterThan(RENDER_ORDER.GROUP_STROKE);
    expect(RENDER_ORDER.OPENING).toBeLessThan(RENDER_ORDER.OFF_BOARD);
  });
});
