import { beforeEach, describe, expect, it } from 'vitest';
import { DEFAULT_BASEPLATE_PARAMS } from '@/core/baseplateDefaults';
import { mm } from '@/core/types';
import { INITIAL_AUTO_MARGINS_STATE, isMarked, useAutoMarginsStore } from './autoMargins';

const filled = { ...DEFAULT_BASEPLATE_PARAMS, paddingLeft: mm(5), paddingRight: mm(5) };

describe('useAutoMarginsStore', () => {
  beforeEach(() => useAutoMarginsStore.setState(INITIAL_AUTO_MARGINS_STATE));

  it('knows the margins that it marked, whatever else the plate has', () => {
    useAutoMarginsStore.getState().mark('a', DEFAULT_BASEPLATE_PARAMS, filled);
    const { marks } = useAutoMarginsStore.getState();

    expect(isMarked(marks, 'a', DEFAULT_BASEPLATE_PARAMS)).toBe(true);
    expect(isMarked(marks, 'a', { ...filled, magnetHoles: true })).toBe(true);
  });

  it.each([
    ['other margins', 'a', { ...filled, paddingLeft: mm(3) }],
    ['another anchor', 'a', { ...filled, paddingAnchor: 'custom' as const }],
    ['another layout', 'b', filled],
  ])('does not know %s', (_name, layoutId, plate) => {
    useAutoMarginsStore.getState().mark('a', filled);

    expect(isMarked(useAutoMarginsStore.getState().marks, layoutId, plate)).toBe(false);
  });
});
