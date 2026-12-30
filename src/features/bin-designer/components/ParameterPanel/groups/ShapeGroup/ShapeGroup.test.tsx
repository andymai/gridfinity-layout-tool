import { describe, it, expect, beforeEach, vi } from 'vitest';
import { render } from '@testing-library/react';
import { ShapeGroup } from './ShapeGroup';
import { useDesignerStore } from '@/features/bin-designer/store';
import { DEFAULT_BIN_PARAMS, DEFAULT_UI_STATE } from '@/features/bin-designer/constants';
import { resetAllStores } from '@/test/testUtils';

vi.mock('@/i18n', async () => await import('@/test/mocks/i18nEcho'));

function helpTargets(container: HTMLElement): string[] {
  return Array.from(container.querySelectorAll('[data-help-target]')).map(
    (el) => el.getAttribute('data-help-target') ?? ''
  );
}

describe('ShapeGroup', () => {
  beforeEach(() => {
    resetAllStores();
    useDesignerStore.setState({
      params: { ...DEFAULT_BIN_PARAMS },
      ui: { ...DEFAULT_UI_STATE },
    });
  });

  it('renders its sections in order', () => {
    const { container } = render(<ShapeGroup />);
    const targets = helpTargets(container);
    const order = [
      'bd-dimensions',
      'bd-overhang',
      'bd-shape',
      'bd-slant',
      'bd-walls',
      'bd-wall-cutouts',
      'bd-low-front',
      'bd-handles',
      'bd-pull-tab',
    ];
    const positions = order.map((target) => targets.indexOf(target));
    expect(
      positions.every((p) => p >= 0),
      `present in ${targets.join()}`
    ).toBe(true);
    expect(positions).toEqual([...positions].sort((a, b) => a - b));
  });

  it('shows print fit, last, while the bin fits the bed', () => {
    const { container } = render(<ShapeGroup />);
    const targets = helpTargets(container);
    expect(targets).toContain('bd-print-fit');
    expect(targets.indexOf('bd-print-fit')).toBeGreaterThan(targets.indexOf('bd-pull-tab'));
  });

  it('holds the grid and height units inside Dimensions', () => {
    const { container } = render(<ShapeGroup />);
    const dimensions = container.querySelector('[data-help-target="bd-dimensions"]');
    expect(dimensions?.querySelector('[data-help-target="bd-units"]')).not.toBeNull();
  });

  it('shows print fit, last, once the bin overruns the bed', () => {
    useDesignerStore.setState({ params: { ...DEFAULT_BIN_PARAMS, width: 8, depth: 3 } });
    const { container } = render(<ShapeGroup />);
    const targets = helpTargets(container);
    expect(targets).toContain('bd-print-fit');
    expect(targets.indexOf('bd-print-fit')).toBeGreaterThan(targets.indexOf('bd-pull-tab'));
  });
});
