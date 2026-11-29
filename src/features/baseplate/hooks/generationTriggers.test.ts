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
});
