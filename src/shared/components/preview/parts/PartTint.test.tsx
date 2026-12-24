import { render } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { GreaterDepth } from 'three';
import { PartTint } from './PartTint';

const invalidate = vi.fn();
vi.mock('@react-three/fiber', () => ({
  useThree: () => ({ invalidate }),
  useFrame: () => {},
}));

const WALL = new Float32Array([-10, 0, 8, 10, 0, 8, 10, 0, 16]);
const EDGE = WALL.subarray(0, 6);

it('tints a part under the pointer lighter than a selected one, which has an outline', () => {
  const { container, rerender } = render(
    <PartTint surface={WALL} color="#3b82f6" selected={false} />
  );
  const opacity = (): number =>
    Number(container.querySelector('meshbasicmaterial')?.getAttribute('opacity'));
  const hovered = opacity();
  expect(container.querySelector('mesh')).not.toBeNull();
  expect(container.querySelector('linesegments')).toBeNull();
  rerender(<PartTint surface={WALL} outline={EDGE} color="#3b82f6" selected />);
  expect(container.querySelector('linesegments')).not.toBeNull();
  expect(opacity()).toBeGreaterThan(hovered);
});

it('shows a part that is behind something, fainter', () => {
  const { container } = render(<PartTint surface={WALL} color="#3b82f6" selected />);
  const [seen, hidden] = [...container.querySelectorAll('meshbasicmaterial')].map((material) => ({
    opacity: Number(material.getAttribute('opacity')),
    depthFunc: material.getAttribute('depthfunc'),
  }));
  expect(seen.depthFunc).toBeNull();
  expect(hidden.depthFunc).toBe(String(GreaterDepth));
  expect(hidden.opacity).toBeLessThan(seen.opacity);
});

it('stays out of sight there where nothing hides a part for long', () => {
  const { container } = render(
    <PartTint surface={WALL} outline={EDGE} color="#3b82f6" selected seeThrough={false} />
  );
  expect(container.querySelectorAll('meshbasicmaterial')).toHaveLength(1);
  expect(container.querySelectorAll('linebasicmaterial')).toHaveLength(1);
});

it('marks what has its tint apart from the other tint, so one shows through the other', () => {
  const bitsOf = (selected: boolean) =>
    [
      ...render(
        <PartTint surface={WALL} color="#3b82f6" selected={selected} />
      ).container.querySelectorAll('meshbasicmaterial'),
    ].map((material) =>
      ['stencilref', 'stencilwritemask', 'stencilfuncmask'].map((name) =>
        Number(material.getAttribute(name))
      )
    );
  const [selected, hovered] = [bitsOf(true).flat(), bitsOf(false).flat()];
  expect([new Set(selected).size, new Set(hovered).size]).toEqual([1, 1]);
  expect(selected[0] & hovered[0]).toBe(0);
});

it('draws a frame when it comes and when it goes', () => {
  invalidate.mockClear();
  const { unmount } = render(<PartTint surface={WALL} color="#3b82f6" selected={false} />);
  expect(invalidate).toHaveBeenCalled();
  invalidate.mockClear();
  unmount();
  expect(invalidate).toHaveBeenCalled();
});
