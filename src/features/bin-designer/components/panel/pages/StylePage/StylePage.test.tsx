import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render } from '@testing-library/react';
import { StylePage } from './StylePage';
import { useDesignerStore } from '@/features/bin-designer/store';
import { useLayoutStore } from '@/core/store/layout';
import { designId } from '@/core/types';
import { createTestBin, createTestLayout, resetAllStores } from '@/test/testUtils';
import { DEFAULT_BIN_PARAMS, DEFAULT_UI_STATE } from '@/features/bin-designer/constants';

vi.mock('@/i18n', async () => await import('@/test/mocks/i18nEcho'));

describe('StylePage', () => {
  beforeEach(() => {
    useDesignerStore.setState({
      params: { ...DEFAULT_BIN_PARAMS },
      ui: { ...DEFAULT_UI_STATE },
    });
  });

  afterEach(() => {
    resetAllStores();
  });

  it('hides typography until the design carries text', () => {
    const { container } = render(<StylePage />);
    expect(container.querySelector('[data-help-target="bd-type"]')).toBeNull();
    // The rest of Style still renders.
    expect(container.querySelector('[data-help-target="bd-colors"]')).not.toBeNull();
  });

  it('composes its sections with their help targets once text exists', () => {
    useDesignerStore.setState({
      params: {
        ...DEFAULT_BIN_PARAMS,
        compartments: { ...DEFAULT_BIN_PARAMS.compartments, compartmentTexts: ['A'] },
      },
    });
    const { container } = render(<StylePage />);
    for (const target of ['bd-type', 'bd-colors', 'bd-wall-style', 'bd-floor-pattern']) {
      expect(container.querySelector(`[data-help-target="${target}"]`), target).not.toBeNull();
    }
  });

  it('shows typography for a blank tab captioned by a linked bin label', () => {
    useDesignerStore.setState({
      currentDesignId: 'design-1',
      params: { ...DEFAULT_BIN_PARAMS, label: { ...DEFAULT_BIN_PARAMS.label, enabled: true } },
    });
    useLayoutStore.setState({
      layout: createTestLayout({
        bins: [createTestBin({ linkedDesignId: designId('design-1'), label: 'Bolts' })],
      }),
    });
    const { container } = render(<StylePage />);
    expect(container.querySelector('[data-help-target="bd-type"]')).not.toBeNull();
  });
});
