import { describe, expect, it } from 'vitest';
import { DEFAULT_BIN_PARAMS } from '../constants/defaults';
import type { BinParams, Cutout } from '../types';
import { checkBinDesignMembers, pocketCopies } from './binDesignChecks';

const pocket = (id: string, x: number, groupId: string | null = null): Cutout => ({
  id,
  shape: 'rectangle',
  x,
  y: 2,
  width: 10,
  depth: 10,
  cutDepth: 5,
  rotation: 0,
  cornerRadius: 0,
  label: '',
  groupId,
});

const solid = (cutouts: Cutout[]): BinParams => ({
  ...DEFAULT_BIN_PARAMS,
  width: 2,
  depth: 2,
  style: 'solid',
  base: { ...DEFAULT_BIN_PARAMS.base, solid: true },
  cutouts,
});

describe('pocketCopies', () => {
  it('counts no pocket on a floor that is not solid, and each member of a group', () => {
    expect(pocketCopies({ ...solid([pocket('a', 2)]), base: DEFAULT_BIN_PARAMS.base })).toBe(0);
    expect(pocketCopies(solid([pocket('a', 2), pocket('b', 20, 'g'), pocket('c', 40, 'g')]))).toBe(
      3
    );
  });
});

describe('checkBinDesignMembers', () => {
  it('keeps the pocket ids of a finding', () => {
    const found = checkBinDesignMembers(solid([pocket('a', 2), pocket('b', 12.5)]), 256, 256);
    expect(found).toContainEqual({
      finding: expect.objectContaining({ code: 'pocketThinWall' }),
      members: [expect.objectContaining({ id: 'a' }), expect.objectContaining({ id: 'b' })],
    });
  });

  it('checks no pocket past the copies that the pocket checks run on', () => {
    const many = Array.from({ length: 401 }, (_, i) => pocket(`p${i}`, 2));
    const found = checkBinDesignMembers(solid(many), 256, 256);
    expect(found.filter((one) => one.finding.code.startsWith('pocket'))).toEqual([
      { finding: { code: 'pocketsTooMany', severity: 'warning' }, members: [] },
    ]);
  });
});
