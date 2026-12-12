import { describe, it, expect, beforeEach, vi } from 'vitest';
import { render } from '@testing-library/react';
import { LidGroup } from './LidGroup';
import { useDesignerStore } from '@/features/bin-designer/store';
import { DEFAULT_BIN_PARAMS, DEFAULT_UI_STATE } from '@/features/bin-designer/constants';
import { resetAllStores } from '@/test/testUtils';

vi.mock('@/i18n', async () => await import('@/test/mocks/i18nEcho'));

describe('LidGroup', () => {
  beforeEach(() => {
    resetAllStores();
    useDesignerStore.setState({
      params: { ...DEFAULT_BIN_PARAMS },
      ui: { ...DEFAULT_UI_STATE },
    });
  });

  it('renders its sections in order', () => {
    const { container } = render(<LidGroup />);
    const targets = Array.from(container.querySelectorAll('[data-help-target]')).map((el) =>
      el.getAttribute('data-help-target')
    );
    const order = ['bd-lid', 'bd-pull-tab', 'bd-handles'];
    const positions = order.map((target) => targets.indexOf(target));
    expect(
      positions.every((p) => p >= 0),
      `present in ${targets.join()}`
    ).toBe(true);
    expect(positions).toEqual([...positions].sort((a, b) => a - b));
  });
});
