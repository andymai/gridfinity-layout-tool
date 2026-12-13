import { describe, expect, it } from 'vitest';
import { binId, gridUnits, heightUnits } from '@/core/types';
import type { Bin } from '@/core/types';
import { createTestBin, createTestLayout } from '@/test/testUtils';
import type { CheckCode, FindingMember, MemberedFinding } from '@/agent/contract';
import { addedFindings } from './findingDiff';
import { checkLayoutMembers } from './layoutChecks';

const found = (
  code: CheckCode,
  members: readonly FindingMember[],
  key?: string
): MemberedFinding => ({
  finding: {
    code,
    severity: 'warning',
    count: members.length,
    ...(key === undefined ? {} : { key }),
  },
  members,
});

describe('addedFindings', () => {
  it('adds nothing when the second run finds the same', () => {
    const run = [
      found('pocketThinWall', [
        { id: 'a', mm: 0.8 },
        { id: 'b', mm: 0.8 },
      ]),
      found('featureUnavailable', [], 'labelTab'),
    ];
    expect(addedFindings(run, run)).toEqual([]);
  });

  it('adds a finding with one fixed and one new member, though its count stays', () => {
    const before = [found('binsOverlap', [{ id: 'a' }, { id: 'b' }])];
    const after = [found('binsOverlap', [{ id: 'b' }, { id: 'c' }])];
    expect(addedFindings(before, after)).toEqual(after);
  });

  it('adds a member whose margin shrinks, and not one whose margin grows', () => {
    const before = [found('pocketThinWall', [{ id: 'a', mm: 0.8 }])];
    const worse = [found('pocketThinWall', [{ id: 'a', mm: 0.5 }])];
    const better = [found('pocketThinWall', [{ id: 'a', mm: 1 }])];
    const noise = [found('pocketThinWall', [{ id: 'a', mm: 0.8 - 1e-9 }])];
    expect(addedFindings(before, worse)).toEqual(worse);
    expect(addedFindings(before, better)).toEqual([]);
    expect(addedFindings(before, noise)).toEqual([]);
  });

  it('keys a finding with no members by its code and key', () => {
    const before = [found('featureUnavailable', [], 'labelTab'), found('needsSplit', [])];
    expect(addedFindings(before, [found('featureUnavailable', [], 'labelTab')])).toEqual([]);
    expect(addedFindings(before, [found('needsSplit', [])])).toEqual([]);
    const other = [found('featureUnavailable', [], 'scoop')];
    expect(addedFindings(before, other)).toEqual(other);
    const fresh = [found('partOverBed', [])];
    expect(addedFindings(before, fresh)).toEqual(fresh);
  });

  it('keeps a member to its code', () => {
    const before = [found('binsOverlap', [{ id: 'a' }])];
    const after = [found('binOutOfDrawer', [{ id: 'a' }])];
    expect(addedFindings(before, after)).toEqual(after);
  });

  it('marks an overlap as added when another bin takes the place of the one moved away', () => {
    const layoutOf = (bins: Bin[]) =>
      createTestLayout({
        drawer: { width: gridUnits(4), depth: gridUnits(3), height: heightUnits(6) },
        bins,
      });
    const a = createTestBin({ id: binId('a'), label: 'A' });
    const b = createTestBin({ id: binId('b'), label: 'B' });
    const c = createTestBin({ id: binId('c'), label: 'C' });
    const before = checkLayoutMembers(layoutOf([a, b]));
    const after = checkLayoutMembers(layoutOf([{ ...a, x: gridUnits(3), y: gridUnits(2) }, b, c]));
    expect(before.map((one) => one.finding)).toEqual([
      { code: 'binsOverlap', severity: 'problem', count: 2, names: ['A', 'B'] },
    ]);
    expect(after.map((one) => one.finding)).toEqual([
      { code: 'binsOverlap', severity: 'problem', count: 2, names: ['B', 'C'] },
    ]);
    expect(addedFindings(before, after).map((one) => one.finding.code)).toEqual(['binsOverlap']);
  });
});
