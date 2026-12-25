import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import { useToastStore } from '@/core/store';
import { DEFAULT_BIN_PARAMS } from '@/features/bin-designer/constants';
import type * as Manifest from '@/features/bin-designer/settingsManifest';
import { useDesignerStore } from '@/features/bin-designer/store';
import type { BinParams } from '@/features/bin-designer/types';
import { resetAllStores } from '@/test/testUtils';
import { BinFeatureList } from './BinFeatureList';

const variant = vi.hoisted(() => ({ isVariant: false, isLoading: false, parentName: 'Parent' }));
const jump = vi.hoisted(() => vi.fn<typeof Manifest.jumpToDesignerControl>());
vi.mock('@/features/bin-designer/hooks/useVariantContext', () => ({
  useVariantContext: () => variant,
}));
vi.mock('@/features/bin-designer/settingsManifest', async (original) => ({
  ...(await original<typeof Manifest>()),
  jumpToDesignerControl: jump,
}));

const D = DEFAULT_BIN_PARAMS;
const PARAMS: BinParams = {
  ...D,
  scoop: { ...D.scoop, enabled: true },
  interiorFilletMm: 2,
  compartments: { ...D.compartments, cols: 3, rows: 1, cells: [0, 1, 2] },
};

beforeEach(() => {
  resetAllStores();
  useDesignerStore.setState(useDesignerStore.getInitialState());
  useDesignerStore.setState({ params: PARAMS });
  Object.assign(variant, { isVariant: false, isLoading: false });
  jump.mockClear();
});

const store = () => useDesignerStore.getState();
const selected = () => store().ui.selectedPartKey;
const onEndTool = vi.fn();
const onLeave = vi.fn();
const show = (over: Partial<Parameters<typeof BinFeatureList>[0]> = {}) => {
  onEndTool.mockClear();
  onLeave.mockClear();
  return render(<BinFeatureList onEndTool={onEndTool} onLeave={onLeave} {...over} />);
};
const section = (name: string) => within(screen.getByRole('region', { name }));
const row = (name: string | RegExp) => section('On').getByRole('button', { name });

it('selects the one part of a feature, and lets go of it on a second press', () => {
  show();
  fireEvent.click(row('Finger scoop'));
  expect(selected()).toBe('scoop');
  expect(row('Finger scoop')).toHaveAttribute('aria-pressed', 'true');
  expect(onEndTool).toHaveBeenCalledOnce();
  expect(onLeave).toHaveBeenCalledOnce();
  fireEvent.click(row('Finger scoop'));
  expect(selected()).toBeNull();
  expect(jump).not.toHaveBeenCalled();
});

it('opens a feature with several parts, and lights the one under the pointer', () => {
  show();
  fireEvent.click(row(/^Dividers/));
  expect(row(/^Dividers/)).toHaveAttribute('aria-expanded', 'true');
  expect(onLeave).not.toHaveBeenCalled();
  const divider = row('Comp 2 ↔ Comp 3');
  fireEvent.pointerEnter(divider);
  const lit = store().ui.hoveredPartKey;
  expect(lit).toMatch(/^divider:/);
  fireEvent.pointerLeave(divider);
  expect(store().ui.hoveredPartKey).toBeNull();
  fireEvent.click(divider);
  expect(selected()).toBe(lit);
});

it('begins with the feature of the selected part open', () => {
  act(() => store().setSelectedPartKey('wall:left'));
  show();
  expect(row('Left wall')).toHaveAttribute('aria-pressed', 'true');
});

it('leads to the settings of a feature that has no part to light', () => {
  show();
  fireEvent.click(row(/^Interior fillet/));
  expect(jump).toHaveBeenLastCalledWith('bd-interior-fillet', undefined, {
    focus: true,
    opensFolds: false,
  });
  expect(onLeave).toHaveBeenCalledOnce();
  expect(selected()).toBeNull();
});

it('adds a feature, takes the keyboard to its new row and offers a way back', () => {
  show();
  const before = store().params;
  fireEvent.click(section('Off').getByRole('button', { name: 'Add Handles' }));
  expect(store().params.handles.enabled).toBe(true);
  expect(row(/^Handles/)).toHaveFocus();
  expect(section('Off').queryByRole('button', { name: 'Add Handles' })).toBeNull();
  const [toast] = useToastStore.getState().toasts;
  expect(toast.message).toBe('Added: Handles');
  act(() => toast.action?.onClick());
  expect(store().params.handles).toEqual(before.handles);
});

it('takes the keyboard to an added feature that has no part to select', () => {
  useDesignerStore.setState({ params: { ...PARAMS, interiorFilletMm: 0 } });
  show();
  fireEvent.click(section('Off').getByRole('button', { name: 'Add Interior fillet' }));
  expect(row('Interior fillet')).toHaveFocus();
});

it('says why a feature can not be added, without a button for it', () => {
  useDesignerStore.setState({
    params: { ...PARAMS, base: { ...PARAMS.base, stackingLip: false } },
  });
  show();
  const lid = section('Off').getByText(/^Lid/).closest('li');
  expect(lid).toHaveTextContent(/stacking lip/i);
  expect(within(lid as HTMLElement).queryByRole('button')).toBeNull();
});

it('leaves a linked variant to its parent', () => {
  variant.isVariant = true;
  show();
  expect(screen.queryByRole('region', { name: 'Off' })).toBeNull();
  expect(screen.getByText('These values come from Parent.')).toBeInTheDocument();
  fireEvent.click(row('Finger scoop'));
  expect(selected()).toBe('scoop');
});

it('leaves nothing lit behind', () => {
  const { unmount } = show();
  fireEvent.pointerEnter(row('Finger scoop'));
  expect(store().ui.hoveredPartKey).toBe('scoop');
  unmount();
  expect(store().ui.hoveredPartKey).toBeNull();
});

it('brings a hidden part back into view once it is chosen', () => {
  act(() => {
    store().updateLid({ enabled: true });
    store().setHiddenParts(['lid', 'feet']);
  });
  show();
  fireEvent.click(row('Lid'));
  expect(selected()).toBe('lid');
  expect(store().ui.hiddenParts).toEqual(['feet']);
});
