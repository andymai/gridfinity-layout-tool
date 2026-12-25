import { createRef } from 'react';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useToastStore } from '@/core/store';
import { useLabsStore } from '@/core/store/labs';
import { DEFAULT_BIN_PARAMS } from '@/features/bin-designer/constants';
import type * as Manifest from '@/features/bin-designer/settingsManifest';
import { useCutoutSelection, useDesignerStore } from '@/features/bin-designer/store';
import type { BinParams, CompartmentConfig, Cutout } from '@/features/bin-designer/types';
import { useAskAiEntry } from '@/shared/askAi/askAiEntry';
import type { PartBarHandle } from '@/shared/components/preview/parts/PartBar';
import { resetAllStores } from '@/test/testUtils';
import { PartToolbar } from './PartToolbar';

const variant = vi.hoisted(() => ({
  isVariant: false,
  isLoading: false,
  parentId: 'p',
  parentName: 'Parent',
}));
const screenSize = vi.hoisted(() => ({ isDesktop: true }));
const openParent = vi.hoisted(() => vi.fn());
const jump = vi.hoisted(() => vi.fn<typeof Manifest.jumpToDesignerControl>());
vi.mock('@/features/bin-designer/hooks/useVariantContext', () => ({
  useVariantContext: () => variant,
}));
vi.mock('@/shared/hooks/useResponsive', () => ({ useResponsive: () => screenSize }));
vi.mock('@/features/bin-designer/utils/openParentDesign', () => ({ openParentDesign: openParent }));
vi.mock('@/features/bin-designer/settingsManifest', async (original) => ({
  ...(await original<typeof Manifest>()),
  jumpToDesignerControl: jump,
}));

const PARAMS: BinParams = {
  ...DEFAULT_BIN_PARAMS,
  scoop: { ...DEFAULT_BIN_PARAMS.scoop, enabled: true },
  compartments: { ...DEFAULT_BIN_PARAMS.compartments, cols: 2, rows: 1, cells: [0, 1] },
};

beforeEach(() => {
  resetAllStores();
  useDesignerStore.setState(useDesignerStore.getInitialState());
  useDesignerStore.setState({ params: PARAMS });
  useAskAiEntry.setState({ ask: null });
  variant.isVariant = false;
  variant.isLoading = false;
  screenSize.isDesktop = true;
  jump.mockClear();
});

const store = () => useDesignerStore.getState();
const handle = createRef<PartBarHandle>();
const show = () => render(<PartToolbar handle={handle} />);
/** With the frame that the view draws next, which gives the toolbar its place. */
const select = (key: string): void => {
  act(() => store().setSelectedPartKey(key));
  act(() => handle.current?.moveTo({ left: 100, right: 300, top: 200, bottom: 300 }));
};
const bar = () => screen.queryByRole('toolbar');
const button = (name: string) => screen.queryByRole('button', { name });
const press = (name: string): void => {
  const el = button(name);
  if (!el) throw new Error(`no button ${name}`);
  fireEvent.click(el);
};

it('comes with a selected part, under its name, and goes with it', () => {
  show();
  expect(bar()).toBeNull();
  select('divider:y:1:0');
  expect(bar()).toHaveAccessibleName('Divider');
  select('divider:y:9:9');
  expect(bar()).toBeNull();
});

it('waits for its place before it shows', () => {
  show();
  act(() => store().setSelectedPartKey('wall:front'));
  expect(bar()).toBeNull();
  select('wall:front');
  expect(bar()).toBeVisible();
});

describe('the sizes of the part', () => {
  const fields = () =>
    screen.queryAllByRole('spinbutton').map((el) => el.getAttribute('aria-label'));
  const type = (name: string, text: string): void => {
    const field = screen.getByRole('spinbutton', { name });
    fireEvent.change(field, { target: { value: text } });
    fireEvent.keyDown(field, { key: 'Enter' });
  };
  const thickness = () => store().params.wallThickness;
  const WALLS = 'Thickness, all walls (mm)';

  it('are the thickness of the walls, in the sizes that there are', () => {
    show();
    select('wall:front');
    expect(fields()).toEqual([WALLS]);
    for (const [typed, taken] of [
      ['1.7', 1.8],
      ['1', 1.2],
      ['9', 2.6],
    ] as const) {
      type(WALLS, typed);
      expect(thickness()).toBe(taken);
    }
    press(`Decrease ${WALLS}`);
    expect(thickness()).toBe(2.4);
    press(`Increase ${WALLS}`);
    expect(thickness()).toBe(2.6);
    expect(button(`Increase ${WALLS}`)).toBeDisabled();
  });

  it('are no edit when the thickness comes out as it was, so Redo stays', () => {
    show();
    select('wall:front');
    type(WALLS, '1.8');
    act(() => store().undo());
    const { history } = store();
    type(WALLS, '1');
    expect(thickness()).toBe(1.2);
    expect(store().history).toBe(history);
  });

  it('are the width and depth of a compartment, with the reason where one is locked', () => {
    show();
    select('compartment:0');
    expect(fields()).toEqual(['Width (mm)']);
    type('Width (mm)', '30');
    expect(screen.getByRole('spinbutton', { name: 'Width (mm)' })).toHaveValue(30);
    fireEvent.click(screen.getByRole('button', { name: /^Depth \(mm\): / }));
    expect(screen.getByRole('status')).toHaveTextContent("The depth can't change here.");
  });

  it('are not there for a part without one', () => {
    show();
    select('scoop');
    expect(fields()).toEqual([]);
    useDesignerStore.setState({
      params: { ...PARAMS, style: 'solid', base: { ...PARAMS.base, solid: true } },
    });
    select('wall:front');
    expect(bar()).toBeVisible();
    expect(fields()).toEqual([]);
  });

  it('are not there in a linked design, or beside a full-size editor', () => {
    variant.isVariant = true;
    const { unmount } = show();
    select('wall:front');
    expect(bar()).toBeVisible();
    expect(fields()).toEqual([]);
    unmount();
    variant.isVariant = false;
    openBoard('solid');
    show();
    select('wall:front');
    expect(bar()).toBeVisible();
    expect(fields()).toEqual([]);
  });
});

describe('the settings of the part', () => {
  it('come into view on a selection, and leave the keyboard where it is', () => {
    show();
    select('scoop');
    expect(jump).toHaveBeenCalledWith(
      'bd-scoop',
      undefined,
      expect.objectContaining({ focus: false, opensPanel: false, opensFolds: false })
    );
  });

  it('are not waited for once another part is selected', () => {
    show();
    select('scoop');
    const waiting = jump.mock.calls[0][2]?.signal;
    expect(waiting?.aborted).toBe(false);
    select('wall:front');
    expect(waiting?.aborted).toBe(true);
  });

  it('do not come back into view when the design changes', () => {
    const { compartments } = DEFAULT_BIN_PARAMS;
    const setGrid = (own: Partial<CompartmentConfig>) =>
      act(() =>
        useDesignerStore.getState().setParam('compartments', {
          ...compartments,
          cols: 2,
          cells: [0, 1],
          ...own,
        })
      );
    setGrid({});
    show();
    select('divider:y:1:0');
    expect(jump).toHaveBeenCalledTimes(1);
    setGrid({
      dividerOverrides: [{ compartmentA: 0, compartmentB: 1, offsetStart: 2, offsetEnd: -2 }],
    });
    expect(bar()).toBeVisible();
    expect(jump).toHaveBeenCalledTimes(1);
  });

  it('take the keyboard on Edit', () => {
    show();
    select('wall:front');
    jump.mockClear();
    press('Edit');
    expect(jump).toHaveBeenCalledWith('bd-walls', undefined, { opensFolds: false });
  });

  it('are out of reach while a full-size editor has the place of the panel', () => {
    openBoard('solid');
    show();
    select('wall:front');
    expect(jump).not.toHaveBeenCalled();
    expect(button('Edit')).toBeNull();
  });

  it('are in reach where the editor is open but has no place on the page', () => {
    openBoard('standard');
    show();
    select('wall:front');
    expect(button('Edit')).toBeVisible();
    act(() => store().setSelectedPartKey(null));
    openBoard('solid');
    screenSize.isDesktop = false;
    select('wall:front');
    expect(button('Edit')).toBeVisible();
  });
});

const openBoard = (style: BinParams['style']): void =>
  act(() =>
    useDesignerStore.setState((s) => ({
      params: { ...s.params, style },
      ui: { ...s.ui, cutoutEditorOpen: true, cutoutTarget: 'bin' },
    }))
  );

describe('a cutout that was drawn', () => {
  const drawn = (id: string, over: Partial<Cutout> = {}): Cutout => ({
    ...{ id, shape: 'rectangle', x: 5, y: 5, width: 20, depth: 10, cutDepth: 5 },
    ...{ rotation: 0, cornerRadius: 0, label: '', groupId: null },
    ...over,
  });
  const requested = () => useCutoutSelection.getState().requested;
  beforeEach(() => {
    useCutoutSelection.setState({ requested: null });
    const inSet = { groupId: 'g', parentGroups: ['set'] };
    const cutouts = [drawn('a'), drawn('b', inSet), drawn('c', { ...inSet, hidden: true })];
    const base = { ...PARAMS.base, solid: true };
    useDesignerStore.setState({ params: { ...PARAMS, style: 'solid', base, cutouts } });
  });

  it('opens in the editor, selected with its whole group', () => {
    show();
    select('cutout:g');
    expect(bar()).toHaveAccessibleName('Group of 2');
    expect(requested()).toBeNull();
    press('Edit');
    expect(store().ui).toMatchObject({ cutoutEditorOpen: true, cutoutTarget: 'bin' });
    expect(requested()).toEqual({ ids: ['b', 'c'], context: ['set'] });
  });

  it('is selected in an editor that is open already', () => {
    openBoard('solid');
    show();
    select('wall:front');
    expect(requested()).toBeNull();
    select('cutout:a');
    expect(requested()).toEqual({ ids: ['a'], context: [] });
    expect(screen.queryByRole('toolbar')).toBeNull();
    expect(jump).not.toHaveBeenCalled();
  });

  it('is let go of when the editor turns to another one, but not when it closes', () => {
    const onBoard = (...ids: string[]) =>
      act(() => useCutoutSelection.getState().setSelectedIds(new Set(ids)));
    openBoard('solid');
    show();
    onBoard('b');
    select('cutout:a');
    onBoard('a');
    onBoard('a', 'b');
    expect(store().ui.selectedPartKey).toBe('cutout:a');
    onBoard('b');
    expect(store().ui.selectedPartKey).toBeNull();

    select('cutout:a');
    onBoard('a');
    act(() => {
      store().setCutoutEditorOpen(false);
      useCutoutSelection.getState().setSelectedIds(new Set());
    });
    expect(store().ui.selectedPartKey).toBe('cutout:a');
  });

  it('leads to its place in the list where there is no room for the editor', () => {
    screenSize.isDesktop = false;
    show();
    select('cutout:a');
    expect(jump).toHaveBeenLastCalledWith('bd-interior', 'bd-cutout-a', expect.anything());
    press('Edit');
    expect(jump).toHaveBeenLastCalledWith('bd-interior', 'bd-cutout-a', { opensFolds: false });
    expect(store().ui.cutoutEditorOpen).toBe(false);
  });

  it('goes with Remove, but not while the board of the lid takes the edits', async () => {
    show();
    select('cutout:a');
    act(() => store().setCutoutEditorOpen(true, 'lid'));
    expect(button('Remove')).toBeNull();
    act(() => store().setCutoutEditorOpen(false));
    press('Remove');
    expect(store().params.cutouts.map(({ id }) => id)).toEqual(['b', 'c']);
    const [toast] = useToastStore.getState().toasts;
    expect(toast.message).toBe('Removed: Rectangle 20×10');
    await act(async () => toast.action?.onClick());
    expect(store().params.cutouts).toHaveLength(3);
  });
});

describe('Hide', () => {
  it('takes a lid out of the view, keeps it in the design and offers it back', async () => {
    act(() => store().setParam('lid', { ...PARAMS.lid, enabled: true }));
    show();
    select('lid');
    press('Hide');
    expect(store().ui.hiddenParts).toEqual(['lid']);
    expect(store().ui.selectedPartKey).toBeNull();
    expect(store().params.lid.enabled).toBe(true);
    const [toast] = useToastStore.getState().toasts;
    expect(toast).toMatchObject({
      message: 'Hidden from view: Lid',
      action: { label: 'Show' },
    });
    await act(async () => toast.action?.onClick());
    expect(store().ui.hiddenParts).toEqual([]);
  });

  it('is not there for a part of the bin itself', () => {
    show();
    select('scoop');
    expect(button('Hide')).toBeNull();
  });
});

describe('Remove', () => {
  it('leads to the settings of a tray only while the panel has them', () => {
    const slide = { ...PARAMS.slide, enabled: true };
    useDesignerStore.setState({
      params: { ...DEFAULT_BIN_PARAMS, width: 3, depth: 3, height: 8, slide },
    });
    show();
    select('tray');
    expect(button('Hide')).toBeVisible();
    expect(button('Remove')).toBeVisible();
    expect(button('Edit')).toBeNull();
    act(() => void useLabsStore.getState().enableFeature('sliding_tray'));
    expect(button('Edit')).toBeVisible();
  });

  it('turns a lid off', () => {
    act(() => store().setParam('lid', { ...PARAMS.lid, enabled: true }));
    show();
    select('lid');
    press('Remove');
    expect(store().params.lid.enabled).toBe(false);
    expect(store().ui.hiddenParts).toEqual([]);
  });

  it('takes the part away, lets go of it and offers a way back', async () => {
    show();
    select('scoop');
    press('Remove');
    expect(store().params.scoop.enabled).toBe(false);
    expect(store().ui.selectedPartKey).toBeNull();
    const [toast] = useToastStore.getState().toasts;
    expect(toast.message).toBe('Removed: Finger scoop');
    await act(async () => toast.action?.onClick());
    expect(store().params.scoop.enabled).toBe(true);
  });

  it('says that a lid waits for the lip', () => {
    act(() => store().setParam('lid', { ...PARAMS.lid, enabled: true }));
    show();
    select('lip');
    press('Remove');
    expect(useToastStore.getState().toasts[0].message).toContain('The lid needs the stacking lip');
  });

  it('says nothing of a sliding lid, which runs without the lip', () => {
    act(() =>
      store().setParam('lid', { ...PARAMS.lid, enabled: true, attachment: 'slide' as const })
    );
    show();
    select('lip');
    press('Remove');
    expect(useToastStore.getState().toasts[0].message).toBe('Removed: Stacking lip');
  });

  it('is not there for a wall', () => {
    show();
    select('wall:front');
    expect(button('Remove')).toBeNull();
  });
});

it('steps aside, and comes back in its place', () => {
  const { rerender } = render(<PartToolbar handle={handle} />);
  select('wall:front');
  rerender(<PartToolbar handle={handle} away />);
  expect(bar()).toBeNull();
  expect(store().ui.selectedPartKey).toBe('wall:front');
  rerender(<PartToolbar handle={handle} />);
  expect(bar()).toBeVisible();
});

it('hands the part to Ask AI, where Ask AI is on', () => {
  show();
  select('wall:left');
  expect(button('Ask AI')).toBeNull();
  const session = 7;
  act(() => useDesignerStore.setState({ designSession: session }));
  const ask = vi.fn();
  act(() => useAskAiEntry.setState({ ask }));
  const send = (words: string): void => {
    press('Ask AI');
    const field = screen.getByRole('textbox', { name: 'Your question' });
    fireEvent.change(field, { target: { value: words } });
    fireEvent.keyDown(field, { key: 'Enter' });
  };
  send('Thicker');
  expect(ask).toHaveBeenLastCalledWith({
    ...{ way: 'part', text: 'Left wall: Thicker', send: true },
    part: { session, key: 'wall:left' },
  });
  // A bin has more than one of them.
  select('divider:y:1:0');
  send('Lower');
  const text = 'Divider (Comp 1 ↔ Comp 2): Lower';
  expect(ask).toHaveBeenLastCalledWith({
    ...{ way: 'part', text, send: true },
    part: { session, key: 'divider:y:1:0' },
  });
});

it('leads a linked variant to its parent, and offers no edits', () => {
  variant.isVariant = true;
  show();
  select('scoop');
  expect(button('Edit')).toBeNull();
  expect(button('Remove')).toBeNull();
  press('Open parent');
  expect(openParent).toHaveBeenCalledWith('p');
});

it('offers no edits until it knows whether the design is a linked variant', () => {
  variant.isLoading = true;
  show();
  select('scoop');
  expect(bar()).toHaveAccessibleName('Finger scoop');
  expect(button('Edit')).toBeNull();
  expect(button('Remove')).toBeNull();
});
