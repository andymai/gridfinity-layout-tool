import { describe, it, expect, beforeEach, vi } from 'vitest';
import { render } from '@testing-library/react';
import { FinishingGroup } from './FinishingGroup';
import { useDesignerStore } from '@/features/bin-designer/store';
import { DEFAULT_BIN_PARAMS, DEFAULT_UI_STATE } from '@/features/bin-designer/constants';
import { resetAllStores } from '@/test/testUtils';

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

  it('renders its sections in order', () => {
    const { container } = render(<FinishingGroup />);
    const targets = helpTargets(container);
    const order = ['bd-colors', 'bd-wall-style'];
    const positions = order.map((target) => targets.indexOf(target));
    expect(
      positions.every((p) => p >= 0),
      `present in ${targets.join()}`
    ).toBe(true);
    expect(positions).toEqual([...positions].sort((a, b) => a - b));
  });

  it('leaves floor text and typography to Text, even when the design carries text', () => {
    useDesignerStore.setState({
      params: {
        ...DEFAULT_BIN_PARAMS,
        compartments: { ...DEFAULT_BIN_PARAMS.compartments, compartmentTexts: ['A'] },
      },
    });
    const { container } = render(<FinishingGroup />);
    expect(container.querySelector('[data-help-target="bd-floor-text"]')).toBeNull();
    expect(container.querySelector('[data-help-target="bd-type"]')).toBeNull();
    expect(container.textContent).not.toContain('binDesigner.floor.text.heading');
  });

  it('leaves wall text to Text, even when the design carries wall text', () => {
    useDesignerStore.setState({
      params: { ...DEFAULT_BIN_PARAMS, surfaceText: { walls: { front: 'Cables' } } },
    });
    const { container } = render(<FinishingGroup />);
    expect(container.querySelector('[data-help-target="bd-wall-text"]')).toBeNull();
    expect(container.textContent).not.toContain('binDesigner.walls.text.heading');
    expect(container.querySelector('textarea')).toBeNull();
    expect(container.textContent).toContain('binDesigner.walls.pattern.label');
  });

  it('leaves the units, the print bed and the nozzle to Shape', () => {
    const { container } = render(<FinishingGroup />);
    expect(container.querySelector('[data-help-target="bd-physical-units"]')).toBeNull();
    expect(container.textContent).not.toContain('binDesigner.gridUnit');
    expect(container.textContent).not.toContain('settings.printBed');
    expect(container.textContent).not.toContain('settings.nozzleSize');
  });

  it('leaves label slots and drainage holes to other groups', () => {
    const { container } = render(<FinishingGroup />);
    expect(container.querySelector('[data-help-target="bd-floor-pattern"]')).toBeNull();
    expect(container.querySelector('[data-help-target="bd-label-slots"]')).toBeNull();
    expect(container.textContent).not.toContain('binDesigner.walls.labelSlots.heading');
    expect(container.textContent).not.toContain('binDesigner.base.floorPattern');
  });
});
