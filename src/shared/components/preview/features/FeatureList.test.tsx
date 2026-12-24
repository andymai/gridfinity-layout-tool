import { fireEvent, render, screen, within } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import { FeatureList } from './FeatureList';

const part = (key: string) => ({ key, name: `Part ${key}` });
const LIP = { id: 'lip', name: 'Lip', parts: [part('lip')] };
const WALLS = { id: 'walls', name: 'Walls', parts: [part('left'), part('right')] };
const TEXT = { id: 'text', name: 'Text', parts: [], lock: 'The walls are too thin' };
const LID = { id: 'lid', name: 'Lid', lock: 'Needs the lip' };
const TRAY = { id: 'tray', name: 'Tray' };

const onSelect = vi.fn();
const onHover = vi.fn();
const onShowSettings = vi.fn();
const onAdd = vi.fn<Props['onAdd']>();
const onLeave = vi.fn();
type Props = Parameters<typeof FeatureList>[0];
const list = (over: Partial<Props> = {}) => (
  <FeatureList
    on={[LIP, WALLS, TEXT]}
    off={[LID, TRAY]}
    lightsParts
    selectedKey={null}
    {...{ onSelect, onHover, onShowSettings, onAdd, onLeave }}
    {...over}
  />
);
const button = (name: string | RegExp) => screen.getByRole('button', { name });

beforeEach(() => vi.resetAllMocks());

it('says why a feature is not built, and why one can not be added', () => {
  render(list());
  expect(button(/^Text/)).toHaveTextContent('The walls are too thin');
  const off = within(screen.getByRole('region', { name: 'Off' }));
  expect(off.getByText('Needs the lip')).toBeVisible();
  expect(off.getAllByRole('button')).toEqual([button('Add Tray')]);
});

it('has a note in place of what could be added', () => {
  render(list({ off: [], note: 'Linked to its parent' }));
  expect(screen.getByText('Linked to its parent')).toBeVisible();
  expect(screen.queryByRole('region', { name: 'Off' })).toBeNull();
});

it('goes to what was added: its one part, its several parts, or its settings', () => {
  const { rerender } = render(list({ on: [] }));
  onAdd.mockReturnValueOnce([part('lip')]);
  fireEvent.click(button('Add Tray'));
  expect(onSelect).toHaveBeenLastCalledWith('lip');
  expect(onShowSettings).toHaveBeenLastCalledWith('tray', { focus: false });

  onAdd.mockReturnValueOnce(WALLS.parts);
  rerender(list({ on: [], off: [{ id: 'walls', name: 'Walls' }] }));
  fireEvent.click(button('Add Walls'));
  rerender(list({ on: [WALLS] }));
  expect(button(/^Walls/)).toHaveAttribute('aria-expanded', 'true');
  expect(button(/^Walls/)).toHaveFocus();
  expect(onShowSettings).toHaveBeenLastCalledWith('walls', { focus: false });

  onAdd.mockReturnValueOnce([]);
  fireEvent.click(button('Add Tray'));
  expect(onShowSettings).toHaveBeenLastCalledWith('tray', { focus: false });
  expect(onLeave).not.toHaveBeenCalled();
});

it('stays as it is where nothing was added', () => {
  render(list());
  onAdd.mockReturnValueOnce(null);
  fireEvent.click(button('Add Tray'));
  expect(onShowSettings).not.toHaveBeenCalled();
  expect(onSelect).not.toHaveBeenCalled();
});

it('keeps the light on under a resting mouse while the model is built again', () => {
  const { rerender } = render(list());
  fireEvent.pointerEnter(button('Lip'));
  const next = vi.fn();
  rerender(list({ onHover: next }));
  expect(onHover).toHaveBeenLastCalledWith('lip');
  expect(next).not.toHaveBeenCalled();
});

it('puts out the light as it closes', () => {
  const { unmount } = render(list());
  fireEvent.pointerEnter(button('Lip'));
  expect(onHover).toHaveBeenLastCalledWith('lip');
  unmount();
  expect(onHover).toHaveBeenLastCalledWith(null);
});
