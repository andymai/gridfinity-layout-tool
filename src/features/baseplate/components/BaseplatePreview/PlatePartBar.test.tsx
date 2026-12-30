import { createRef } from 'react';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_BASEPLATE_PARAMS } from '@/core/baseplateDefaults';
import { useToastStore } from '@/core/store';
import { useLayoutStore } from '@/core/store/layout';
import type { StoredBaseplateParams } from '@/core/types';
import { mm } from '@/core/types';
import type * as Dispatcher from '@/shared/help/helpJumpDispatcher';
import { useAskAiEntry } from '@/shared/askAi/askAiEntry';
import type { PartBarHandle } from '@/shared/components/preview/parts/PartBar';
import { setMeasureUnit } from '@/shared/hooks/useMeasureUnit';
import { resetAllStores } from '@/test/testUtils';
import { selectedPart, useBaseplatePageStore } from '../../store/baseplatePageStore';
import type { PlatePart } from '../../utils/plateParts';
import { previewBaseplateParams, updateBaseplateParams } from '../BaseplatePanel/panelState';
import { PlatePartBar } from './PlatePartBar';

const jump = vi.hoisted(() => vi.fn<typeof Dispatcher.jumpToHelpTarget>());
vi.mock('@/shared/help/helpJumpDispatcher', async (original) => ({
  ...(await original<typeof Dispatcher>()),
  jumpToHelpTarget: jump,
}));

const GRID: PlatePart = { key: 'grid', kind: 'grid', sizeMm: [168, 126] };
const LEFT: PlatePart = { key: 'padding:left', kind: 'padding', side: 'left', sizeMm: [15] };
const PIECE: PlatePart = { key: 'piece:B2', kind: 'piece', label: 'B2', sizeMm: [210, 168] };

const setParams = (patch: Partial<StoredBaseplateParams>): void =>
  useLayoutStore.setState(({ layout }) => ({
    layout: { ...layout, baseplateParams: { ...DEFAULT_BASEPLATE_PARAMS, ...patch } },
  }));
const params = () => useLayoutStore.getState().layout.baseplateParams;
const toasts = () => useToastStore.getState().toasts;
const press = (name: string) => fireEvent.click(screen.getByRole('button', { name }));

function show(part: PlatePart): void {
  const handle = createRef<PartBarHandle>();
  useBaseplatePageStore.getState().setSelectedPart(part.key);
  render(<PlatePartBar {...{ handle, part }} away={false} viewCube={false} />);
  act(() => handle.current?.moveTo({ left: 100, right: 300, top: 200, bottom: 300 }));
}

beforeEach(() => {
  resetAllStores();
  useBaseplatePageStore.setState(useBaseplatePageStore.getInitialState(), true);
  useAskAiEntry.setState({ ask: null });
  setParams({ syncWithLayout: false, paddingLeft: mm(15), paddingAnchor: 'c' });
  jump.mockClear();
});

it.each([
  [GRID, 'Grid', '168 × 126 mm'],
  [PIECE, 'Piece B2', '210 × 168 mm'],
])('says what the part is and its size', (part, name, size) => {
  show(part);
  expect(screen.getByRole('toolbar')).toHaveAccessibleName(name);
  expect(screen.getByRole('toolbar')).toHaveTextContent(size);
});

describe('the size of the padding', () => {
  const field = () => screen.getByRole('spinbutton', { name: 'Padding (mm)' });
  const type = (text: string): void => {
    fireEvent.change(field(), { target: { value: text } });
    fireEvent.keyDown(field(), { key: 'Enter' });
  };

  it('can be typed, and the other sides stay', () => {
    const before = params();
    show(LEFT);
    expect(field()).toHaveValue(15);
    type('8.3');
    expect(params()).toEqual({ ...before, paddingLeft: 8.3, paddingAnchor: 'custom' });
    press('Increase Padding (mm)');
    expect(params()?.paddingLeft).toBe(8.5);
  });

  it.each(['0', '0.001'])('takes the part away at %s, with a way back', (typed) => {
    show(LEFT);
    type(typed);
    expect(params()?.paddingLeft).toBe(0);
    expect(selectedPart(useBaseplatePageStore.getState())).toBeNull();
    expect(toasts()).toMatchObject([
      { message: 'Removed: Left padding', action: { label: 'Undo' } },
    ]);
  });

  it('is no edit when it comes out as it was', () => {
    const before = params();
    show(LEFT);
    type('15.001');
    expect(params()).toBe(before);
  });

  it('shows once, and also in the unit that someone measures in', () => {
    show(LEFT);
    expect(screen.getByRole('toolbar')).not.toHaveTextContent('15 mm');
    act(() => setMeasureUnit('cm'));
    expect(screen.getByRole('toolbar')).toHaveTextContent('1.5 cm');
  });

  it('is only for padding', () => {
    show(GRID);
    expect(screen.queryByRole('spinbutton')).toBeNull();
  });
});

describe('Edit', () => {
  it.each([
    [GRID, 'bp-size'],
    [LEFT, 'bp-padding-left'],
    [PIECE, 'bp-pieces'],
  ])('goes to the setting of the part, with the keyboard', (part, controlId) => {
    show(part);
    press('Edit');
    expect(jump).toHaveBeenCalledWith(
      { surface: 'baseplate', controlId },
      { focus: true, opensFolds: false }
    );
  });

  it('goes to the sync switch while the size follows the layout, and the bar says so', () => {
    setParams({ syncWithLayout: true });
    show(GRID);
    expect(screen.getByText('Synced with the layout')).toBeVisible();
    press('Edit');
    expect(jump.mock.calls[0][0].controlId).toBe('bp-sync');
  });
});

it('asks about the part by its name, where Ask AI is on', () => {
  const ask = vi.fn();
  useAskAiEntry.setState({ ask });
  show(LEFT);
  press('Ask AI');
  const field = screen.getByRole('textbox', { name: 'Your question' });
  fireEvent.change(field, { target: { value: 'Why?' } });
  fireEvent.keyDown(field, { key: 'Enter' });
  expect(ask).toHaveBeenCalledWith({
    way: 'part',
    text: 'Left padding: Why?',
    send: true,
    part: { session: 0, key: 'padding:left' },
  });
});

describe('Remove', () => {
  it('is only for padding', () => {
    show(GRID);
    expect(screen.queryByRole('button', { name: 'Remove' })).toBeNull();
  });

  it('takes the padding of its side away, with a way back', async () => {
    const before = params();
    show(LEFT);
    press('Remove');
    expect(params()).toEqual({ ...before, paddingLeft: 0, paddingAnchor: 'custom' });
    expect(selectedPart(useBaseplatePageStore.getState())).toBeNull();
    expect(toasts()).toMatchObject([
      { message: 'Removed: Left padding', action: { label: 'Undo' } },
    ]);
    await act(async () => toasts()[0].action?.onClick());
    expect(params()).toEqual(before);
  });

  it.each([
    ['a later edit', updateBaseplateParams],
    ['a slider that moves', previewBaseplateParams],
  ])('offers no way back once there is %s', (_, edit) => {
    show(LEFT);
    press('Remove');
    expect(toasts()).toHaveLength(1);
    act(() => edit({ paddingRight: mm(4) }));
    expect(toasts()).toEqual([]);
  });
});
