import { describe, it, expect, beforeEach, vi } from 'vitest';
import { render } from '@testing-library/react';
import { InteriorGroup } from './InteriorGroup';
import { useDesignerStore } from '@/features/bin-designer/store';
import { useLabsStore } from '@/core/store';
import { DEFAULT_BIN_PARAMS, DEFAULT_UI_STATE } from '@/features/bin-designer/constants';
import { resetAllStores } from '@/test/testUtils';

vi.mock('@/i18n', async () => await import('@/test/mocks/i18nEcho'));

function setSlideFlag(enabled: boolean): void {
  useLabsStore.setState((s) => ({
    preferences: {
      ...s.preferences,
      enabledFeatures: { ...s.preferences.enabledFeatures, sliding_tray: enabled },
    },
  }));
}

function helpTargets(container: HTMLElement): string[] {
  return Array.from(container.querySelectorAll('[data-help-target]')).map(
    (el) => el.getAttribute('data-help-target') ?? ''
  );
}

describe('InteriorGroup', () => {
  beforeEach(() => {
    resetAllStores();
    useDesignerStore.setState({
      params: { ...DEFAULT_BIN_PARAMS, style: 'standard' },
      ui: { ...DEFAULT_UI_STATE },
    });
    setSlideFlag(false);
  });

  it('renders its sections in order', () => {
    setSlideFlag(true);
    const { container } = render(<InteriorGroup />);
    const targets = helpTargets(container);
    const order = [
      'bd-interior',
      'bd-label-tabs',
      'bd-label-slots',
      'bd-interior-fillet',
      'bd-scoop',
      'bd-knife-rest',
      'bd-slide-tray',
    ];
    const positions = order.map((target) => targets.indexOf(target));
    expect(
      positions.every((p) => p >= 0),
      `present in ${targets.join()}`
    ).toBe(true);
    expect(positions).toEqual([...positions].sort((a, b) => a - b));
  });

  it('leaves the slide tray out while its flag is off', () => {
    const { container } = render(<InteriorGroup />);
    expect(container.querySelector('[data-help-target="bd-slide-tray"]')).toBeNull();
  });

  it('leaves label tabs out of a bin that is not standard', () => {
    useDesignerStore.setState({ params: { ...DEFAULT_BIN_PARAMS, style: 'solid' } });
    const { container } = render(<InteriorGroup />);
    expect(container.querySelector('[data-help-target="bd-label-tabs"]')).toBeNull();
    expect(container.querySelector('[data-help-target="bd-scoop"]')).not.toBeNull();
  });

  it('shows label slots, with their plate controls, after label tabs', () => {
    useDesignerStore.setState({
      params: {
        ...DEFAULT_BIN_PARAMS,
        style: 'standard',
        wallLabelSlots: {
          enabled: true,
          sides: { front: true, back: false, left: false, right: false },
          everyCells: 1,
        },
      },
    });
    const { container } = render(<InteriorGroup />);
    const slots = container.querySelector('[data-help-target="bd-label-slots"]');
    expect(slots?.textContent).toContain('binDesigner.walls.labelSlots.heading');
    expect(slots?.textContent).toContain('binDesigner.walls.labelSlots.sides');
  });

  it('keeps label slots for a bin without label tabs', () => {
    useDesignerStore.setState({ params: { ...DEFAULT_BIN_PARAMS, style: 'solid' } });
    const { container } = render(<InteriorGroup />);
    expect(container.querySelector('[data-help-target="bd-label-slots"]')).not.toBeNull();
  });
});
