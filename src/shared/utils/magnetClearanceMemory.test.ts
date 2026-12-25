import { beforeEach, describe, expect, it } from 'vitest';
import { MAGNET_CLEARANCE_STORAGE_KEY } from '@/core/storage/storageKeys';
import {
  holeWithRememberedClearance,
  loadMagnetClearance,
  saveMagnetClearance,
} from './magnetClearanceMemory';

const LIMITS = { min: 4, max: 10 };

describe('magnet clearance memory', () => {
  beforeEach(() => localStorage.clear());

  it('gives the default magnet the remembered clearance', () => {
    saveMagnetClearance(0.3);
    expect(holeWithRememberedClearance(6.5, undefined, LIMITS)).toEqual({
      hole: 6.3,
      clearance: undefined,
    });
  });

  it('changes nothing without a memory, or with the same clearance', () => {
    expect(holeWithRememberedClearance(6.5, undefined, LIMITS)).toBeNull();
    saveMagnetClearance(0.5);
    expect(holeWithRememberedClearance(6.5, undefined, LIMITS)).toBeNull();
  });

  it('ignores a stored value out of range', () => {
    localStorage.setItem(MAGNET_CLEARANCE_STORAGE_KEY, '7');
    expect(loadMagnetClearance()).toBeNull();
  });
});
