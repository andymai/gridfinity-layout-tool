import { render } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { DEFAULT_BIN_PARAMS } from '@/features/bin-designer/constants';
import { binParts } from '@/features/bin-designer/utils/partRegions';
import { PartHighlight } from './PartHighlight';

const invalidate = vi.fn();
vi.mock('@react-three/fiber', () => ({ useThree: () => ({ invalidate }) }));

// One face of the front wall, from the middle of the bin outwards.
const y = -41;
const mesh = {
  vertices: new Float32Array([-10, y, 8, 10, y, 8, 10, y, 18]),
  indices: new Uint32Array([0, 1, 2]),
};
function wall() {
  const parts = binParts(DEFAULT_BIN_PARAMS);
  const part = parts.find(({ key }) => key === 'wall:front') ?? parts[0];
  const { compartments } = DEFAULT_BIN_PARAMS;
  return { bin: { mesh, parts, compartments }, part, color: '#3b82f6', cut: null };
}

it('tints a part under the pointer, and outlines it once it is selected', () => {
  const shared = wall();
  const { container, rerender } = render(<PartHighlight {...shared} selected={false} />);
  const opacity = (): number =>
    Number(container.querySelector('meshbasicmaterial')?.getAttribute('opacity'));
  const hovered = opacity();
  expect(container.querySelector('mesh')).not.toBeNull();
  expect(container.querySelector('linesegments')).toBeNull();
  rerender(<PartHighlight {...shared} selected />);
  expect(container.querySelector('linesegments')).not.toBeNull();
  expect(opacity()).toBeGreaterThan(hovered);
});

it('draws a frame when it comes and when it goes', () => {
  invalidate.mockClear();
  const { unmount } = render(<PartHighlight {...wall()} selected={false} />);
  expect(invalidate).toHaveBeenCalled();
  invalidate.mockClear();
  unmount();
  expect(invalidate).toHaveBeenCalled();
});
