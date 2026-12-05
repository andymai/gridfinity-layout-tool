import { describe, expect, it } from 'vitest';
import { catalogProblem, toolSetSpecOf } from './toolSetSpec';

describe('toolSetSpecOf', () => {
  it('fills the defaults of Add a tool set', () => {
    expect(toolSetSpecOf({ family: 'hexKey', units: 'metric', sizes: ['3'] })).toEqual({
      family: 'hexKey',
      units: 'metric',
      sizes: ['3'],
      style: 'flat',
      clearanceMm: 0.4,
      labelSizeMm: 5,
      fingerChannel: true,
    });
  });

  it('keeps the values that the input names', () => {
    const spec = toolSetSpecOf({
      family: 'combinationWrench',
      units: 'sae',
      sizes: ['1/2'],
      clearanceMm: 1,
      labelSizeMm: 0,
      fingerChannel: false,
    });
    expect(spec).toMatchObject({ clearanceMm: 1, labelSizeMm: 0, fingerChannel: false });
  });
});

describe('catalogProblem', () => {
  const spec = toolSetSpecOf({ family: 'hexKey', units: 'metric', sizes: ['3', '4'] });

  it('passes sizes that the catalog holds', () => {
    expect(catalogProblem(spec)).toBeNull();
  });

  it('names a size that is there twice', () => {
    expect(catalogProblem({ ...spec, sizes: ['3', '3'] })).toBe('sizes names "3" twice.');
  });

  it('names an unknown size and lists the real ones', () => {
    const problem = catalogProblem({ ...spec, sizes: ['3', '99'] });
    expect(problem).toContain('no size "99"');
    expect(problem).toContain('Its sizes are 1.3, 1.5, 2, ');
  });
});
