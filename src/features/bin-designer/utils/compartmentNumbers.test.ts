import { beforeEach, describe, expect, it } from 'vitest';
import { isErr } from '@/core/result';
import { DEFAULT_BIN_PARAMS } from '@/features/bin-designer/constants';
import { useDesignerStore } from '@/features/bin-designer/store';
import type { BinParams, CompartmentConfig } from '@/features/bin-designer/types';
import { getDrawnCompartmentIds } from '@/features/bin-designer/utils/bentoDraw';
import {
  compartmentNumbers,
  resizeCompartment,
} from '@/features/bin-designer/utils/compartmentNumbers';

const grid = (cols: number, rows: number, cells: readonly number[]): CompartmentConfig => ({
  ...DEFAULT_BIN_PARAMS.compartments,
  ...{ cols, rows, cells: [...cells] },
});
const bin = (compartments: CompartmentConfig, own: Partial<BinParams> = {}): BinParams => ({
  ...DEFAULT_BIN_PARAMS,
  ...{ width: 3, depth: 2, height: 6, compartments },
  ...own,
});
const TILES = grid(3, 2, [0, 1, 2, 3, 4, 5]);
const MERGED = grid(3, 2, [0, 1, 2, 3, 3, 3]);

const params = () => useDesignerStore.getState().params;
const sizes = (id: number): readonly number[] =>
  compartmentNumbers(params(), id).map(({ mm }) => Number(mm.toFixed(2)));
const locks = (id: number): readonly (string | null)[] =>
  compartmentNumbers(params(), id).map(({ size }) => ('lock' in size ? size.lock : null));
const resize = (id: number, axis: 'width' | 'depth', mm: number) =>
  resizeCompartment(useDesignerStore.getState(), id, axis, mm);

beforeEach(() => {
  useDesignerStore.setState(useDesignerStore.getInitialState());
  useDesignerStore.setState({ params: bin(TILES) });
});

describe('in a full grid', () => {
  it('sets the column, and the next one takes the rest', () => {
    const [before, last] = [sizes(1)[0] + sizes(0)[0], sizes(2)[0]];
    expect(isErr(resize(0, 'width', 30))).toBe(false);
    expect(sizes(0)[0]).toBe(30);
    expect(sizes(3)[0]).toBe(30);
    expect(sizes(1)[0]).toBeCloseTo(before - 30, 1);
    expect(sizes(2)[0]).toBeCloseTo(last, 1);
  });

  it('takes the rest from the one before at the end', () => {
    const first = sizes(0)[0];
    resize(2, 'width', 30);
    expect(sizes(2)[0]).toBe(30);
    expect(sizes(0)[0]).toBeCloseTo(first, 1);
  });

  it('keeps the sizes of the other axis', () => {
    resize(0, 'depth', 25);
    resize(0, 'width', 30);
    expect(sizes(0)).toEqual([30, 25]);
  });

  it('goes as far as the neighbor has room', () => {
    const [{ size }] = compartmentNumbers(params(), 0);
    if ('lock' in size) throw new Error('locked');
    expect(isErr(resize(0, 'width', size.maxMm))).toBe(false);
    expect(sizes(1)[0]).toBeCloseTo(size.minMm, 1);
  });

  it('is one step to undo', () => {
    resize(0, 'width', 30);
    useDesignerStore.getState().undo();
    expect(params().compartments).toEqual(TILES);
  });

  it('is locked without a neighbor, and in depth under label tabs', () => {
    useDesignerStore.setState({ params: bin(grid(3, 1, [0, 1, 2])) });
    expect(locks(1)).toEqual([null, 'noNeighbor']);
    const label = { ...DEFAULT_BIN_PARAMS.label, enabled: true };
    useDesignerStore.setState({ params: bin(TILES, { label }) });
    expect(locks(1)).toEqual([null, 'labelTabs']);
  });
});

describe('beside merged compartments', () => {
  beforeEach(() => useDesignerStore.setState({ params: bin(MERGED) }));

  it('moves the walls that it shares', () => {
    expect(isErr(resize(0, 'width', 30))).toBe(false);
    expect(sizes(0)[0]).toBeCloseTo(30, 1);
    expect(params().compartments.cells).toEqual(MERGED.cells);
  });

  it('is locked where no one compartment is beside it', () => {
    expect(locks(0)).toEqual([null, 'noNeighbor']);
  });
});

describe('on a Bento board with free space', () => {
  const drawn = () => [...getDrawnCompartmentIds(params().compartments)];

  it.each([
    ['cells', TILES, {}],
    ['one region', grid(3, 1, [0, 1, 1]), { mergeBackground: true, backgroundIds: [1] }],
  ])('leaves it free, as %s', (_, cells, marks) => {
    const board = { ...cells, ...marks, drawnUnitCells: [0] };
    useDesignerStore.setState({ params: bin(board) });
    expect(isErr(resize(0, 'width', 30))).toBe(false);
    expect(sizes(0)[0]).toBeCloseTo(30, 1);
    expect(drawn()).toEqual([0]);
    expect(params().compartments).toMatchObject(board);
  });

  it('still sizes whole columns once all of it is drawn', () => {
    useDesignerStore.setState({
      params: bin({ ...TILES, drawnUnitCells: [0, 1, 2, 3, 4, 5] }),
    });
    resize(0, 'width', 30);
    expect([sizes(0)[0], sizes(3)[0]]).toEqual([30, 30]);
  });
});

it('has no sizes where there is no single one', () => {
  expect(compartmentNumbers(bin(grid(2, 2, [0, 1, 0, 0])), 0)).toEqual([]);
  expect(compartmentNumbers(bin(TILES, { style: 'slotted' }), 0)).toEqual([]);
});
