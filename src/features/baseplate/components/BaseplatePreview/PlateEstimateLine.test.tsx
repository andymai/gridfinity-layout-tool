import { act, render, screen } from '@testing-library/react';
import { beforeEach, expect, it } from 'vitest';
import { DEFAULT_BASEPLATE_PARAMS } from '@/core/baseplateDefaults';
import { gridUnits, mm } from '@/core/types';
import { useLayoutStore } from '@/core/store/layout';
import type { ResolvedBaseplateParams } from '@/shared/types/bin';
import { resetAllStores } from '@/test/testUtils';
import { storedGenerationInput } from '../../hooks/storedGenerationInput';
import { useBaseplatePageStore } from '../../store/baseplatePageStore';
import { screwHolesWith } from '../../utils/plateSwitches';
import type { StackPreviewTower } from '../../utils/stackPreview';
import { PlateEstimateLine } from './PlateEstimateLine';

const PARAMS = { magnetHoles: false } as ResolvedBaseplateParams;
const MAGNETS = { magnetHoles: true, lightweight: true } as ResolvedBaseplateParams;

/** A tetrahedron with three edges of `mm` that meet at right angles, so about `mm`³ / 6. */
function solid(mm: number) {
  return {
    vertices: new Float32Array([0, 0, 0, mm, 0, 0, 0, mm, 0, 0, 0, mm]),
    normals: new Float32Array(12),
    indices: new Uint32Array([0, 2, 1, 0, 1, 3, 0, 3, 2, 1, 2, 3]),
    edgeVertices: new Float32Array(),
    error: null,
    timingMs: 0,
  };
}

type PageState = ReturnType<typeof useBaseplatePageStore.getState>;
const show = (state: object): void =>
  act(() => useBaseplatePageStore.setState(state as Partial<PageState>));
const grams = (): number =>
  Number(/· (\d+) g$/.exec(screen.getByText(/to print/).textContent)?.[1]);
const minutes = (): number => {
  const [, h = '0', m = '0'] =
    /(?:(\d+)h)? ?(?:(\d+)m)? to/.exec(screen.getByText(/to print/).textContent) ?? [];
  return Number(h) * 60 + Number(m);
};

beforeEach(() => {
  resetAllStores();
  useBaseplatePageStore.setState(useBaseplatePageStore.getInitialState(), true);
});

it('says nothing until there is a plate', () => {
  const { container } = render(<PlateEstimateLine params={PARAMS} />);
  expect(container).toBeEmptyDOMElement();
  show({ generation: { status: 'complete', mesh: solid(60), epoch: 1 } });
  expect(grams()).toBeGreaterThan(0);
});

it('counts each piece of a split plate as a print, and the rails as one more', () => {
  const mesh = solid(60);
  show({ generation: { status: 'complete', mesh, epoch: 1 } });
  render(<PlateEstimateLine params={PARAMS} />);
  const [oneGrams, oneMinutes] = [grams(), minutes()];
  show({ tiling: { isSplit: true, pieces: [], margins: [] }, pieceMeshes: [{ mesh }, { mesh }] });
  expect(Math.abs(grams() - 2 * oneGrams)).toBeLessThanOrEqual(1);
  expect(minutes()).toBe(2 * oneMinutes);
  show({ marginMeshes: [{ mesh }, { mesh }] });
  expect(Math.abs(grams() - 4 * oneGrams)).toBeLessThanOrEqual(2);
  expect(minutes()).toBeGreaterThan(3 * oneMinutes);
  expect(minutes()).toBeLessThan(4 * oneMinutes);
});

it('counts every plate of a stack, in one print for each tower', () => {
  const mesh = solid(60);
  show({ generation: { status: 'complete', mesh, epoch: 1 } });
  const { rerender } = render(<PlateEstimateLine params={PARAMS} />);
  const [oneGrams, oneMinutes] = [grams(), minutes()];
  const tower = (rest: object) => ({ mesh, ...rest }) as unknown as StackPreviewTower;
  const stack = (...towers: StackPreviewTower[]) => (
    <PlateEstimateLine params={PARAMS} stack={{ towers, copies: 4 }} />
  );
  rerender(stack(tower({ copies: 4 })));
  expect(Math.abs(grams() - 4 * oneGrams)).toBeLessThanOrEqual(2);
  expect(minutes()).toBeLessThan(4 * oneMinutes);
  show({ marginMeshes: [{ mesh }] });
  expect(Math.abs(grams() - 8 * oneGrams)).toBeLessThanOrEqual(4);
  show({ marginMeshes: [] });
  rerender(stack(tower({ copies: 2, layers: [{ mesh }, { mesh: solid(1) }] })));
  expect(Math.abs(grams() - oneGrams)).toBeLessThanOrEqual(1);
});

it('takes all pieces for one print when the plate is not to be split', () => {
  const mesh = solid(60);
  show({ tiling: { isSplit: true, pieces: [], margins: [] }, pieceMeshes: [{ mesh }, { mesh }] });
  render(<PlateEstimateLine params={PARAMS} />);
  const [apartGrams, apartMinutes] = [grams(), minutes()];
  show({ splitExport: false });
  expect(grams()).toBe(apartGrams);
  expect(minutes()).toBeLessThan(apartMinutes - 10);
});

it.each([
  ['hides the weight of pieces with a screw floor that the plate in one piece has not', 6, false],
  ['keeps the weight where the pieces and the plate in one piece have the same floor', 8, true],
])('%s', (_, headMm, shown) => {
  useLayoutStore.setState(({ layout }) => ({
    layout: {
      ...layout,
      drawer: { ...layout.drawer, width: gridUnits(7), depth: gridUnits(7) },
      printBedSize: mm(256),
      baseplateParams: {
        ...DEFAULT_BASEPLATE_PARAMS,
        magnetHoles: false,
        screwHoles: screwHolesWith(undefined, { headDiameter: mm(headMm) }),
      },
    },
  }));
  const { params } = storedGenerationInput();
  expect(params.screwPadThicknessMm).toBeGreaterThan(0);

  show({
    tiling: { isSplit: true, pieces: [], margins: [] },
    pieceMeshes: [{ mesh: solid(60) }, { mesh: solid(60) }],
  });
  render(<PlateEstimateLine params={params} />);
  expect(grams()).toBeGreaterThan(0);
  show({ splitExport: false });
  expect(screen.queryByText(/to print/) !== null).toBe(shown);
});

it('waits for every rail', () => {
  const mesh = solid(60);
  const tiling = { isSplit: true, pieces: [], margins: [{}, {}] };
  show({ tiling, pieceMeshes: [{ mesh }], marginMeshes: [{ mesh }] });
  const { container } = render(<PlateEstimateLine params={PARAMS} />);
  expect(container).toBeEmptyDOMElement();
  show({ marginMeshes: [{ mesh }, { mesh }] });
  expect(grams()).toBeGreaterThan(0);
});

it('waits for the real plate where the stand-in weighs something else', () => {
  show({ generation: { status: 'generating', mesh: solid(60), epoch: 1 }, showsStandIn: true });
  const { container, rerender } = render(<PlateEstimateLine params={MAGNETS} />);
  expect(container).toBeEmptyDOMElement();
  rerender(<PlateEstimateLine params={PARAMS} />);
  expect(grams()).toBeGreaterThan(0);
  rerender(<PlateEstimateLine params={MAGNETS} />);
  show({ showsStandIn: false });
  expect(grams()).toBeGreaterThan(0);
});
