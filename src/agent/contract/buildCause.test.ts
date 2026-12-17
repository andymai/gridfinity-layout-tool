import { describe, expect, it } from 'vitest';
import { findBuildCauseData, findBuildCauseInput, formatFindBuildCause } from './buildCause';
import type { BuildCauseFix, FindBuildCauseData } from './buildCause';

const hide: BuildCauseFix = {
  tool: 'propose_cutout_changes',
  set: [{ path: 'p1.hidden', value: true }],
};

describe('formatFindBuildCause', () => {
  it('says what the search found for each outcome, with the next step for the reader', () => {
    const say = (data: FindBuildCauseData): string => {
      expect(findBuildCauseData.safeParse(data).success).toBe(true);
      return formatFindBuildCause(data);
    };
    expect(say({ outcome: 'noDesign' })).toBe(
      'No bin design is open in the bin designer, so there is no build to test.'
    );
    expect(say({ outcome: 'stopped', design: 'Tray', why: 'changed' })).toContain(
      'the design changed while it ran. Read the design again with read_my_design.'
    );
    expect(say({ outcome: 'stopped', design: 'Tray', why: 'closed' })).toContain(
      'the bin designer closed while it ran. It runs only while the design is open'
    );
    expect(say({ outcome: 'stopped', design: 'Tray', why: 'timeLimit' })).toContain(
      'stopped after 10 minutes with no answer. Find the cause under the failed build'
    );
    expect(say({ outcome: 'builds', design: 'Tray' })).toContain(
      'builds as it is now, so no setting causes the failure'
    );
    expect(say({ outcome: 'base', design: 'Tray', failure: 'Fuse failed' })).toContain(
      'so turning them off does not fix it. Look for the cause in another setting'
    );
    expect(say({ outcome: 'none', design: 'Tray', failure: null })).toContain(
      'So no single removal fixes the build. Two or more of them can each break it, or they break it only together.'
    );
    const pocket = say({
      outcome: 'culprit',
      design: 'Tray',
      failure: 'Fuse failed',
      culprit: { kind: 'pocket', id: 'p1', shape: 'rectangle', label: 'Pliers' },
      fix: hide,
    });
    expect(pocket).toContain('A hidden pocket stays in the design and cuts nothing');
    expect(pocket).toContain('one Undo reverts it.');
  });
});

describe('findBuildCauseData', () => {
  it('takes only the fixes that the search makes', () => {
    const base = {
      outcome: 'culprit',
      design: 'Tray',
      failure: null,
      culprit: { kind: 'pocket', id: 'p1', shape: 'rectangle', label: '' },
    };
    expect(findBuildCauseData.safeParse({ ...base, fix: hide }).success).toBe(true);
    // A pocket fix hides one pocket; a design fix needs at least one setting.
    const two = { ...hide, set: [...hide.set, { path: 'p2.hidden', value: true }] };
    expect(findBuildCauseData.safeParse({ ...base, fix: two }).success).toBe(false);
    const empty = { tool: 'propose_design_changes', set: [] };
    expect(findBuildCauseData.safeParse({ ...base, fix: empty }).success).toBe(false);
    const odd = { ...base, culprit: { ...base.culprit, id: 'p 1' }, fix: hide };
    expect(findBuildCauseData.safeParse(odd).success).toBe(false);
  });

  it('takes no input, as the search runs on the open design', () => {
    expect(findBuildCauseInput.safeParse({}).success).toBe(true);
    expect(findBuildCauseInput.safeParse({ design: 'Tray' }).success).toBe(false);
  });
});
