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

  it('shows drainage holes after the base sections', () => {
    const { container } = render(<BaseGroup />);
    const targets = Array.from(container.querySelectorAll('[data-help-target]')).map((el) =>
      el.getAttribute('data-help-target')
    );
    expect(targets.indexOf('bd-floor-pattern')).toBeGreaterThan(targets.indexOf('bd-base'));
    expect(targets.indexOf('bd-base')).toBeGreaterThanOrEqual(0);
    const pattern = container.querySelector('[data-help-target="bd-floor-pattern"]');
    expect(pattern?.textContent).toContain('binDesigner.base.floorPattern');
    expect(container.querySelector('[data-help-target="bd-base"]')?.contains(pattern)).toBe(false);
  });

  it('does not show the top rim', () => {
    const { container } = render(<BaseGroup />);
    expect(container.querySelector('[data-help-target="bd-top-rim"]')).toBeNull();
    expect(container.textContent).not.toContain('binDesigner.base.section.stacking');
  });
});
