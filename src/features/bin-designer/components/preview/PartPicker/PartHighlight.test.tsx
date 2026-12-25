import { render } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { OrthographicCamera } from 'three';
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
  const own = parts.filter(({ key }) => key === 'wall:front');
  const bodies = [{ piece: null, mesh, shift: [0, 0] as const }];
  const bin = { bodies, parts, params: DEFAULT_BIN_PARAMS, plates: [] };
  return { bin, parts: own, color: '#3b82f6', cut: null };
}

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

it('is outlined once it is selected', () => {
  const { container, rerender } = render(<PartHighlight {...wall()} selected={false} />);
  expect(container.querySelector('linesegments')).toBeNull();
  rerender(<PartHighlight {...wall()} selected />);
  expect(container.querySelector('linesegments')).not.toBeNull();
});

it('spans the pieces that it runs through, each where it is drawn', () => {
  const camera = new OrthographicCamera(-100, 100, 50, -50, 1, 500);
  camera.up.set(0, 0, 1);
  camera.position.set(0, -200, 13);
  camera.lookAt(0, 0, 13);
  camera.updateMatrixWorld(true);
  const { bin, ...shared } = wall();
  const bodies = [-5, 5].map((x, i) => ({ piece: String(i), mesh, shift: [x, 0] as const }));
  const onPlace = vi.fn();
  // Keeps what lies to the left of 12, which is 7 in the frame of the second piece.
  const cut = [-1, 0, 0, 12] as const;
  render(
    <PartHighlight {...shared} bin={{ ...bin, bodies }} cut={cut} selected onPlace={onPlace} />
  );
  drawn.frame({ camera, size: { width: 800, height: 400 } });
  const [place] = onPlace.mock.calls[0];
  expect(place.left).toBeCloseTo(400 - 15 * 4);
  expect(place.right).toBeCloseTo(400 + 12 * 4);
});
