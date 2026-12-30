import { describe, expect, it } from 'vitest';
import { REFUSED_DESIGN_PATHS } from '@/agent/changes/designChanges';
import { valueAt } from '@/agent/changes/settingsPatch';
import { binDesignDefaults } from '@/features/bin-designer/domain';
import { openKeys, optionalSettingsText, settingPaths, suggestSettings } from './settingPaths';

const isUnder = (path: string, root: string): boolean =>
  path === root || path.startsWith(`${root}.`);

/** The parts of a list, cut at each comma that is not in braces. */
function partsOf(list: string): string[] {
  const parts = [''];
  let depth = 0;
  for (const letter of list) {
    depth += letter === '{' ? 1 : letter === '}' ? -1 : 0;
    if (letter === ',' && depth === 0) parts.push('');
    else parts[parts.length - 1] += letter;
  }
  return parts.map((part) => part.trim());
}

/** The paths that the text names, read as the model has to read them. */
function pathsIn(text: string): string[] {
  const lists = new Map<string, string>();
  const read = (parent: string, list: string): string[] =>
    partsOf(list).flatMap((part) => {
      const [, key, inner] = /^(\w+)(?: \{(.*)\})?$/.exec(part) ?? [];
      if (key === undefined) throw new Error(`not a setting: ${part}`);
      const path = parent === '' ? key : `${parent}.${key}`;
      if (inner === undefined) return [path];
      const keys = inner.startsWith('as ') ? (lists.get(inner.slice(3)) ?? '') : inner;
      lists.set(path, keys);
      return [path, ...read(path, keys)];
    });
  return text.split('; ').flatMap((section) => {
    const [places, list] = section.includes(': ') ? section.split(': ') : ['', section];
    return places.split(', ').flatMap((place) => read(place, list));
  });
}

describe('settingPaths', () => {
  it('holds the settings at each depth, and none that a design change refuses', () => {
    const paths = settingPaths();
    expect(paths).toEqual(
      expect.arrayContaining(['width', 'label', 'label.enabled', 'label.textStyle.offset.x'])
    );
    expect(new Set(paths).size).toBe(paths.length);
    const refused = paths.filter((path) =>
      REFUSED_DESIGN_PATHS.some((root) => isUnder(path, root))
    );
    expect(refused).toEqual([]);
    expect(openKeys('lid')).not.toContain('cutouts');
  });
});

describe('optionalSettingsText', () => {
  const defaults = binDesignDefaults();
  const text = optionalSettingsText(defaults);

  it('names each setting that a new design leaves out, and no other', () => {
    const left = settingPaths().filter((path) => valueAt(defaults, path) === undefined);
    expect(pathsIn(text).sort()).toEqual([...left].sort());
  });

  it('stays short, because each question sends it', () => {
    expect(text.length).toBeLessThan(2_800);
  });

  it('is empty for a design that leaves nothing out', () => {
    const whole: Record<string, unknown> = {};
    for (const path of settingPaths()) {
      const keys = path.split('.');
      const holder = keys
        .slice(0, -1)
        .reduce((at, key) => at[key] as Record<string, unknown>, whole);
      holder[keys[keys.length - 1]] = openKeys(path).length > 0 ? {} : 1;
    }
    expect(optionalSettingsText(whole)).toBe('');
  });
});

describe('suggestSettings', () => {
  it.each([
    ['interiorFillet', 'interiorFilletMm'],
    ['base.interiorFillet', 'interiorFilletMm'],
    ['labelSlots', 'wallLabelSlots'],
    ['scoop.radiusMm', 'scoop.radius'],
    ['scoopRadius', 'scoop.radius'],
    ['lid.hinged', 'lid.hinge'],
    ['base.magnets', 'base.magnetDepth'],
  ])('puts the nearest setting for %s first', (path, nearest) => {
    expect(suggestSettings(path).nearest[0]).toBe(nearest);
  });

  it('gives at most three settings, and not the object that the path is in', () => {
    for (const path of ['label.textStyle.offset.z', 'pullTab.recess', 'base.rim', 'enabled']) {
      const { nearest } = suggestSettings(path);
      expect(nearest.length).toBeLessThanOrEqual(3);
      expect(nearest.filter((one) => path.startsWith(`${one}.`))).toEqual([]);
    }
  });

  it('gives the keys of the object too, unless a near setting is in it', () => {
    expect(suggestSettings('lid.hinged').keys).toEqual([]);
    expect(suggestSettings('scoop.angle').keys).toEqual(openKeys('scoop'));
    expect(suggestSettings('scoop.zzz')).toEqual({ nearest: [], keys: openKeys('scoop') });
    expect(suggestSettings('zzz')).toEqual({ nearest: [], keys: [] });
    expect(suggestSettings('nowhere.zzz')).toEqual({ nearest: [], keys: [] });
  });

  it('gives only real settings for a hostile path, in a short time', () => {
    const real = new Set(settingPaths());
    const start = performance.now();
    for (const path of ['', '.', '..', '__proto__', 'constructor.prototype', 'a'.repeat(900)]) {
      expect(suggestSettings(path).nearest.filter((one) => !real.has(one))).toEqual([]);
    }
    expect(performance.now() - start).toBeLessThan(1_000);
  });
});
