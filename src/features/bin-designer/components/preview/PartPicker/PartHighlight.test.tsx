import { render } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { GreaterDepth, OrthographicCamera } from 'three';
import { DEFAULT_BIN_PARAMS } from '@/features/bin-designer/constants';
import { binParts } from '@/features/bin-designer/utils/partRegions';
import { PartHighlight } from './PartHighlight';

const invalidate = vi.fn();
const drawn = vi.hoisted(() => ({ frame: (_state: unknown): void => {} }));
vi.mock('@react-three/fiber', () => ({
  useThree: () => ({ invalidate }),
  useFrame: (run: typeof drawn.frame) => {
    drawn.frame = run;
  },
}));

// One face of the front wall, under the lip.
const y = -41;
const mesh = {
  vertices: new Float32Array([-10, y, 8, 10, y, 8, 10, y, 16]),
  indices: new Uint32Array([0, 1, 2]),
};
function wall() {
  const parts = binParts(DEFAULT_BIN_PARAMS);
  const part = parts.find(({ key }) => key === 'wall:front') ?? parts[0];
  const bin = { mesh, parts, params: DEFAULT_BIN_PARAMS, plates: [] };
  return { bin, part, color: '#3b82f6', cut: null };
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

it('shows a part that is behind something, fainter', () => {
  const { container } = render(<PartHighlight {...wall()} selected />);
  const [seen, hidden] = [...container.querySelectorAll('meshbasicmaterial')].map((material) => ({
    opacity: Number(material.getAttribute('opacity')),
    depthFunc: material.getAttribute('depthfunc'),
  }));
  expect(seen.depthFunc).toBeNull();
  expect(hidden.depthFunc).toBe(String(GreaterDepth));
  expect(hidden.opacity).toBeLessThan(seen.opacity);
});

it('marks what has its tint apart from the other tint, so one shows through the other', () => {
  const bitsOf = (selected: boolean) =>
    [
      ...render(<PartHighlight {...wall()} selected={selected} />).container.querySelectorAll(
        'meshbasicmaterial'
      ),
    ].map((material) =>
      ['stencilref', 'stencilwritemask', 'stencilfuncmask'].map((name) =>
        Number(material.getAttribute(name))
      )
    );
  const [selected, hovered] = [bitsOf(true).flat(), bitsOf(false).flat()];
  expect([new Set(selected).size, new Set(hovered).size]).toEqual([1, 1]);
  expect(selected[0] & hovered[0]).toBe(0);
});

it('says where the camera sees it, in px of the canvas', () => {
  // Four px for each mm.
  const camera = new OrthographicCamera(-100, 100, 50, -50, 1, 500);
  camera.up.set(0, 0, 1);
  camera.position.set(0, -200, 13);
  camera.lookAt(0, 0, 13);
  camera.updateMatrixWorld(true);
  const onPlace = vi.fn();
  render(<PartHighlight {...wall()} selected onPlace={onPlace} />);
  drawn.frame({ camera, size: { width: 800, height: 400 } });
  const [place] = onPlace.mock.calls[0];
  expect(place.left).toBeCloseTo(360);
  expect(place.right).toBeCloseTo(440);
  expect(place.bottom - place.top).toBeCloseTo(32);
});

it('is not worked out again as the lid slides, unless a plate slides with it', () => {
  const { rerender } = render(<PartHighlight {...wall()} selected plateSlideMm={0} />);
  const shared = wall();
  rerender(<PartHighlight {...shared} selected plateSlideMm={0} />);
  invalidate.mockClear();
  rerender(<PartHighlight {...shared} selected plateSlideMm={20} />);
  expect(invalidate).not.toHaveBeenCalled();
});

it('draws a frame when it comes and when it goes', () => {
  invalidate.mockClear();
  const { unmount } = render(<PartHighlight {...wall()} selected={false} />);
  expect(invalidate).toHaveBeenCalled();
  invalidate.mockClear();
  unmount();
  expect(invalidate).toHaveBeenCalled();
});
