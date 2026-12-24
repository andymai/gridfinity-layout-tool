import { createRef } from 'react';
import { act, render } from '@testing-library/react';
import { beforeEach, expect, it } from 'vitest';
import { DEFAULT_BIN_PARAMS } from '@/features/bin-designer/constants';
import { useDesignerStore } from '@/features/bin-designer/store';
import type { Cutout } from '@/features/bin-designer/types';
import type { GenerationResult } from '@/features/bin-designer/types/generation';
import { resetAllStores } from '@/test/testUtils';
import type { PartNameTagHandle } from './PartNameTag';
import { PartNameTag } from './PartNameTag';

/** Puts the mesh of the design on screen, as the worker does once it is done. */
function finishBuild(): void {
  const mesh = { vertices: new Float32Array(9), indices: new Uint32Array(3) } as GenerationResult;
  useDesignerStore.setState((s) => ({ generation: { ...s.generation, mesh } }));
}

beforeEach(() => {
  resetAllStores();
  useDesignerStore.setState(useDesignerStore.getInitialState());
  finishBuild();
});

const hover = (key: string | null): void =>
  act(() => useDesignerStore.getState().setHoveredPartKey(key));

function show() {
  const handle = createRef<PartNameTagHandle>();
  const { container } = render(<PartNameTag handle={handle} />);
  const tag = container.firstElementChild as HTMLElement;
  return { handle, tag };
}

it('says what is under the pointer, and nothing beside the bin', () => {
  const { tag } = show();
  expect(tag).toHaveClass('invisible');
  hover('wall:front');
  expect(tag).toHaveTextContent('Front wall');
  expect(tag).not.toHaveClass('invisible');
  hover('no such part');
  expect(tag).toHaveClass('invisible');
});

it('numbers compartments in reading order, from the back', () => {
  const compartments = { ...DEFAULT_BIN_PARAMS.compartments, cols: 1, rows: 2, cells: [0, 1] };
  useDesignerStore.setState({ params: { ...DEFAULT_BIN_PARAMS, compartments } });
  const { tag } = show();
  hover('compartment:1');
  expect(tag).toHaveTextContent('Compartment 1');
});

it('keeps the names of the bin on screen until an edit is built', () => {
  const compartments = { ...DEFAULT_BIN_PARAMS.compartments, cols: 2, rows: 1, cells: [0, 1] };
  useDesignerStore.setState({ params: { ...DEFAULT_BIN_PARAMS, compartments } });
  const { tag } = show();
  hover('divider:y:1:0');
  expect(tag).toHaveTextContent('Divider');
  act(() => useDesignerStore.setState({ params: DEFAULT_BIN_PARAMS }));
  expect(tag).toHaveTextContent('Divider');
  act(finishBuild);
  expect(tag).toHaveClass('invisible');
});

it('follows a rename at once, and names a cutout until the bin is built without it', () => {
  const cutout = (id: string, x: number): Cutout => ({
    id,
    shape: 'rectangle',
    x,
    y: 10,
    width: 20,
    depth: 20,
    cutDepth: 10,
    rotation: 0,
    cornerRadius: 0,
    label: '',
    groupId: 'g',
  });
  const cutouts = [cutout('a', 10), cutout('b', 40)];
  useDesignerStore.setState({
    params: {
      ...DEFAULT_BIN_PARAMS,
      style: 'solid',
      base: { ...DEFAULT_BIN_PARAMS.base, solid: true },
      cutouts,
      cutoutGroupNames: { g: 'Pliers' },
    },
  });
  const { tag } = show();
  hover('cutout:g');
  expect(tag).toHaveTextContent('Pliers');
  act(() => useDesignerStore.getState().setCutoutGroupName('g', 'Cutters'));
  expect(tag).toHaveTextContent('Cutters');
  act(() => useDesignerStore.setState((s) => ({ params: { ...s.params, cutouts: [] } })));
  expect(tag).toHaveTextContent('Pliers');
});

it('stays beside the pointer and inside the view', () => {
  const { handle, tag } = show();
  hover('wall:front');
  Object.defineProperty(tag, 'offsetWidth', { value: 80 });
  Object.defineProperty(tag, 'offsetHeight', { value: 24 });
  const view = { left: 100, top: 50, width: 600, height: 400 } as DOMRect;
  (tag.parentElement as HTMLElement).getBoundingClientRect = () => view;
  handle.current?.moveTo(300, 200);
  expect(tag.style.transform).toBe('translate(214px, 164px)');
  handle.current?.moveTo(690, 445);
  expect(tag.style.transform).toBe('translate(512px, 357px)');
});
