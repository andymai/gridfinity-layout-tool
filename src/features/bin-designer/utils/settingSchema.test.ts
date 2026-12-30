import { describe, expect, it } from 'vitest';
import { binDesignDefaults } from '@/features/bin-designer/domain';
import { valueAt } from '@/agent/changes/settingsPatch';
import { settingPaths } from './settingPaths';
import { kindProblem, settingKeys } from './settingSchema';

describe('settingKeys', () => {
  it('gives the keys of an object, and none for a list, a map, a value or an unknown path', () => {
    expect(settingKeys('scoop')).toContain('radius');
    expect(settingKeys('')).toContain('interiorFilletMm');
    for (const path of ['compartments.floorRaises', 'surfaceText.walls', 'width', 'nothing.here']) {
      expect(settingKeys(path)).toEqual([]);
    }
  });
});

describe('kindProblem', () => {
  it('takes each value that a new design holds, and null, which removes a setting', () => {
    const defaults = binDesignDefaults();
    for (const path of settingPaths()) {
      expect(kindProblem(path, valueAt(defaults, path) ?? null), path).toBeNull();
    }
  });

  it.each([
    ['scoop.radius', '12', 'scoop.radius takes a number or "auto".'],
    ['width', '3', 'width takes a number.'],
    ['label.enabled', 1, 'label.enabled takes true or false.'],
    ['style', 'hollow', 'style takes one of standard, slotted, solid.'],
    ['scoop', 'on', 'scoop takes an object of settings.'],
    ['compartments.cells', 0, 'compartments.cells takes a list.'],
    ['scoop', { radius: { mm: 1 } }, 'scoop.radius takes a number or "auto".'],
    ['labelList', [['a', 5]], 'labelList.0.1 takes a text.'],
    ['surfaceText.walls', { front: null }, 'surfaceText.walls.front takes a text.'],
    ['featureColors.body', 'red', 'featureColors.body takes a color such as #336699.'],
  ])('refuses %s as %j', (path, value, problem) => {
    expect(kindProblem(path, value)).toBe(problem);
  });

  it('takes null in a list only where the schema does', () => {
    expect(kindProblem('compartments.floorRaises', [20, null])).toBeNull();
    expect(kindProblem('compartments.drawnUnitCells', [null])).toContain('drawnUnitCells.0 takes');
  });

  it('takes a short color, as the app does', () => {
    expect(kindProblem('featureColors.body', '#222')).toBeNull();
  });

  it('says what each setting takes in a text that a refusal holds, without the refused value', () => {
    for (const path of settingPaths()) {
      const problem = kindProblem(path, 'no-such-word') ?? kindProblem(path, { bogus: 1 });
      if (problem === null) continue;
      expect(problem).toMatch(new RegExp(`^${path.replaceAll('.', '\\.')} takes .+\\.$`));
      expect(problem.length).toBeLessThanOrEqual(400);
      expect(problem).not.toContain('no-such-word');
    }
  });
});
