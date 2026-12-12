import { describe, it, expect, beforeEach, vi } from 'vitest';
import { render } from '@testing-library/react';
import { TopGroup } from './TopGroup';
import { useDesignerStore } from '@/features/bin-designer/store';
import { DEFAULT_BIN_PARAMS, DEFAULT_UI_STATE } from '@/features/bin-designer/constants';
import { resetAllStores } from '@/test/testUtils';

vi.mock('@/i18n', async () => await import('@/test/mocks/i18nEcho'));

describe('TopGroup', () => {
  beforeEach(() => {
    resetAllStores();
    useDesignerStore.setState({
      params: { ...DEFAULT_BIN_PARAMS },
      ui: { ...DEFAULT_UI_STATE },
    });
  });

  it('shows the top rim first, then the lid', () => {
    const { container } = render(<TopGroup />);
    const targets = Array.from(container.querySelectorAll('[data-help-target]')).map((el) =>
      el.getAttribute('data-help-target')
    );
    expect(targets[0]).toBe('bd-top-rim');
    expect(targets).toContain('bd-lid');
    expect(targets).not.toContain('bd-handles');
    expect(targets).not.toContain('bd-pull-tab');
  });

  it('opens the top rim with the stacking lip controls', () => {
    const { container } = render(<TopGroup />);
    const rim = container.querySelector('[data-help-target="bd-top-rim"]');
    expect(rim?.textContent).toContain('assembledHeight.stackingLip');
    expect(rim?.textContent).toContain('binDesigner.base.lipTip');
    expect(rim?.textContent).toContain('binDesigner.base.lipNotches');
  });
});
