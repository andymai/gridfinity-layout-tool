import { afterEach, describe, expect, it } from 'vitest';
import { DEFAULT_BASEPLATE_PARAMS } from '@/core/baseplateDefaults';
import { saveMagnetClearance } from '@/shared/utils/magnetClearanceMemory';
import { newMountMagnets, newPlateParams } from './newPlateParams';

describe('new plate params', () => {
  afterEach(() => localStorage.clear());

  it('are the defaults without a remembered clearance', () => {
    expect(newPlateParams()).toBe(DEFAULT_BASEPLATE_PARAMS);
    expect(newMountMagnets()).toEqual({ enabled: true, diameter: 6.5, depth: 2 });
  });

  it('take the remembered clearance', () => {
    saveMagnetClearance(0.3);
    expect(newPlateParams().magnetDiameter).toBe(6.3);
    expect(newMountMagnets().diameter).toBe(6.3);
  });

  it('keep an underside hole inside its limit', () => {
    saveMagnetClearance(0.8);
    expect(newPlateParams().magnetDiameter).toBe(6.8);
    expect(newMountMagnets().diameter).toBe(6.5);
  });
});
