import { beforeEach, describe, expect, it } from 'vitest';
import { useLayoutStore } from '@/core/store';
import { layoutId } from '@/core/types';
import { createTestLayout, resetAllStores } from '@/test/testUtils';
import { registerDesignOnScreen } from '../adapter';
import type { DesignRef } from '../adapter';
import { passedElsewhere } from './passedTarget';

let open: DesignRef;

beforeEach(() => {
  resetAllStores();
  open = { designId: 'tray', session: 3 };
  registerDesignOnScreen({
    subscribe: () => () => undefined,
    shows: ({ designId, session }) => designId === open.designId && session === open.session,
  });
  useLayoutStore.setState({ activeLayoutId: layoutId('desk'), layout: createTestLayout() });
});

describe('passedElsewhere', () => {
  const change = { tool: 'design', target: 'open', designId: 'tray', session: 3 };

  it('takes a design change back to its own design, in the bin designer', () => {
    expect(passedElsewhere(change, 'designer')).toBeNull();
    expect(passedElsewhere(change, 'layout')).toBe('design');
    open = { designId: 'box', session: 4 };
    expect(passedElsewhere(change, 'designer')).toBe('design');
    expect(passedElsewhere({ ...change, target: 'copy' }, 'designer')).toBe('design');
  });

  it('takes a new design, a setting and a saved item from any tool', () => {
    for (const data of [
      { ...change, target: 'new', designId: null, session: null },
      { tool: 'appearance', input: {} },
      { tool: 'items', input: {} },
      { tool: 'export', designId: null, session: null },
      { tool: 'copySettings', session: null },
      null,
    ]) {
      expect(passedElsewhere(data, 'baseplate')).toBeNull();
    }
  });

  it('takes a layout or a baseplate change back to its own layout, from any tool', () => {
    for (const data of [{ layoutId: 'desk' }, { tool: 'baseplate', layoutId: 'desk' }]) {
      expect(passedElsewhere(data, 'designer')).toBeNull();
      expect(passedElsewhere({ ...data, layoutId: 'shed' }, 'layout')).toBe('layout');
    }
    expect(
      passedElsewhere({ tool: 'export', layoutId: 'shed', designId: null, session: null }, 'layout')
    ).toBe('layout');
  });

  it('takes an export and a copy of settings back to the design that they start from', () => {
    open = { designId: null, session: 5 };
    const unsaved = { designId: null, session: 5 };
    expect(passedElsewhere({ tool: 'export', ...unsaved }, 'designer')).toBeNull();
    expect(passedElsewhere({ tool: 'copySettings', session: 5 }, 'designer')).toBeNull();
    expect(passedElsewhere({ tool: 'copySettings', session: 6 }, 'designer')).toBe('design');
  });
});
