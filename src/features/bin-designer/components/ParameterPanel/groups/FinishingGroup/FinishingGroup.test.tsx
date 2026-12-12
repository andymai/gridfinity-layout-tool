import { describe, it, expect, beforeEach, vi } from 'vitest';
import { render } from '@testing-library/react';
import { FinishingGroup } from './FinishingGroup';
import { useDesignerStore } from '@/features/bin-designer/store';
import { DEFAULT_BIN_PARAMS, DEFAULT_UI_STATE } from '@/features/bin-designer/constants';
import { useLayoutStore } from '@/core/store/layout';
import { designId } from '@/core/types';
import { createTestBin, createTestLayout, resetAllStores } from '@/test/testUtils';

vi.mock('@/i18n', async () => await import('@/test/mocks/i18nEcho'));

function helpTargets(container: HTMLElement): string[] {
  return Array.from(container.querySelectorAll('[data-help-target]')).map(
    (el) => el.getAttribute('data-help-target') ?? ''
  );
}

describe('FinishingGroup', () => {
  beforeEach(() => {
    resetAllStores();
    useDesignerStore.setState({
      params: { ...DEFAULT_BIN_PARAMS },
      ui: { ...DEFAULT_UI_STATE },
    });
  });

  it('hides typography until the design carries text', () => {
    const { container } = render(<FinishingGroup />);
    expect(container.querySelector('[data-help-target="bd-type"]')).toBeNull();
  });

  it('shows typography when a linked bin captions the blank label tab', () => {
    useDesignerStore.setState({
      currentDesignId: 'design-1',
      params: { ...DEFAULT_BIN_PARAMS, label: { ...DEFAULT_BIN_PARAMS.label, enabled: true } },
    });
    useLayoutStore.setState({
      layout: createTestLayout({
        bins: [createTestBin({ linkedDesignId: designId('design-1'), label: 'Bolts' })],
      }),
    });
    const { container } = render(<FinishingGroup />);
    expect(container.querySelector('[data-help-target="bd-type"]')).not.toBeNull();
  });

  it('renders its sections in order once the design carries text', () => {
    useDesignerStore.setState({
      params: {
        ...DEFAULT_BIN_PARAMS,
        compartments: { ...DEFAULT_BIN_PARAMS.compartments, compartmentTexts: ['A'] },
      },
    });
    const { container } = render(<FinishingGroup />);
    const targets = helpTargets(container);
    const order = ['bd-type', 'bd-colors', 'bd-wall-style', 'bd-floor-text'];
    const positions = order.map((target) => targets.indexOf(target));
    expect(
      positions.every((p) => p >= 0),
      `present in ${targets.join()}`
    ).toBe(true);
    expect(positions).toEqual([...positions].sort((a, b) => a - b));
  });

  it('leaves the units, the print bed and the nozzle to Shape', () => {
    const { container } = render(<FinishingGroup />);
    expect(container.querySelector('[data-help-target="bd-physical-units"]')).toBeNull();
    expect(container.textContent).not.toContain('binDesigner.gridUnit');
    expect(container.textContent).not.toContain('settings.printBed');
    expect(container.textContent).not.toContain('settings.nozzleSize');
  });

  it('keeps floor text but leaves label slots and drainage holes to other groups', () => {
    const { container } = render(<FinishingGroup />);
    expect(container.querySelector('[data-help-target="bd-floor-pattern"]')).toBeNull();
    expect(container.querySelector('[data-help-target="bd-label-slots"]')).toBeNull();
    expect(container.textContent).toContain('binDesigner.floor.text.heading');
    expect(container.textContent).not.toContain('binDesigner.walls.labelSlots.heading');
    expect(container.textContent).not.toContain('binDesigner.base.floorPattern');
  });
});
