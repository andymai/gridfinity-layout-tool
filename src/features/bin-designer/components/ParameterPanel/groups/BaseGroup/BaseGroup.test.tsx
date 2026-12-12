import { describe, it, expect, beforeEach, vi } from 'vitest';
import { render } from '@testing-library/react';
import { BaseGroup } from './BaseGroup';
import { useDesignerStore } from '@/features/bin-designer/store';
import { DEFAULT_BIN_PARAMS, DEFAULT_UI_STATE } from '@/features/bin-designer/constants';
import { resetAllStores } from '@/test/testUtils';

vi.mock('@/i18n', async () => await import('@/test/mocks/i18nEcho'));

describe('BaseGroup', () => {
  beforeEach(() => {
    resetAllStores();
    useDesignerStore.setState({
      params: { ...DEFAULT_BIN_PARAMS },
      ui: { ...DEFAULT_UI_STATE },
    });
  });

  it('renders the base section with its help target', () => {
    const { container } = render(<BaseGroup />);
    expect(container.querySelector('[data-help-target="bd-base"]')).not.toBeNull();
  });

  it('does not show the top rim', () => {
    const { container } = render(<BaseGroup />);
    expect(container.querySelector('[data-help-target="bd-top-rim"]')).toBeNull();
    expect(container.textContent).not.toContain('binDesigner.base.section.stacking');
  });
});
