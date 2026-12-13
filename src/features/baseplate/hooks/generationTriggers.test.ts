import { beforeEach, describe, expect, it } from 'vitest';
import { DEFAULT_BASEPLATE_PARAMS } from '@/core/baseplateDefaults';
import { useLayoutStore } from '@/core/store/layout';
import { mm } from '@/core/types';
import { resetAllStores } from '@/test/testUtils';
import { selectGenerationTriggers } from './generationTriggers';

describe('selectGenerationTriggers', () => {
  beforeEach(() => resetAllStores());

  it('takes the preview params over the stored ones', () => {
    const state = useLayoutStore.getState();
    const preview = { ...DEFAULT_BASEPLATE_PARAMS, paddingLeft: mm(9), magnetHoles: true };
    useLayoutStore.setState({ layout: { ...state.layout, baseplateParams: preview } });
    const stored = selectGenerationTriggers(useLayoutStore.getState());
    useLayoutStore.setState({
      layout: { ...state.layout, baseplateParams: DEFAULT_BASEPLATE_PARAMS },
    });
    expect(selectGenerationTriggers(useLayoutStore.getState(), preview)).toEqual(stored);
    expect(selectGenerationTriggers(useLayoutStore.getState())).not.toEqual(stored);
  });

  it('takes a previewed grid shift over the drawer one on a shaped drawer', () => {
    const state = useLayoutStore.getState();
    useLayoutStore.setState({
      layout: {
        ...state.layout,
        drawer: {
          ...state.layout.drawer,
          outline: {
            vertices: [
              { x: 0, y: 0 },
              { x: 168, y: 0 },
              { x: 168, y: 84 },
              { x: 84, y: 84 },
              { x: 84, y: 168 },
              { x: 0, y: 168 },
            ],
          },
        },
      },
    });
    const live = selectGenerationTriggers(useLayoutStore.getState());
    expect(live.gridShiftX).toBe(0);
    const shifted = selectGenerationTriggers(useLayoutStore.getState(), null, { x: 3, y: -2 });
    expect(shifted.gridShiftX).toBe(3);
    expect(shifted.gridShiftY).toBe(-2);
    expect(useLayoutStore.getState().layout.drawer.gridShiftX ?? 0).toBe(0);
    expect(selectGenerationTriggers(useLayoutStore.getState(), null, null)).toEqual(live);
  });

  it('takes a previewed low-profile base over the layout one', () => {
    const live = selectGenerationTriggers(useLayoutStore.getState());
    expect(live.lowProfileBase).toBe(false);
    const on = selectGenerationTriggers(useLayoutStore.getState(), null, null, true);
    expect(on.lowProfileBase).toBe(true);
    expect(selectGenerationTriggers(useLayoutStore.getState(), null, null, null)).toEqual(live);

    const state = useLayoutStore.getState();
    useLayoutStore.setState({ layout: { ...state.layout, lowProfileBase: true } });
    const off = selectGenerationTriggers(useLayoutStore.getState(), null, null, false);
    expect(off.lowProfileBase).toBe(false);
  });
});
