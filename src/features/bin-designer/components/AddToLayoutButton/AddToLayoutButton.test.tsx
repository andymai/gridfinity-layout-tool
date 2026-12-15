import { describe, it, expect, beforeEach, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { layoutId } from '@/core/types';
import type { LayoutEntry } from '@/core/types';
import { createTestLibrary } from '@/test/testUtils';
import type { AddToLayout } from '../../hooks/useAddToLayout';
import { AddToLayoutButton } from './AddToLayoutButton';

const hook = vi.hoisted(() => ({ value: null as AddToLayout | null }));

vi.mock('../../hooks/useAddToLayout', () => ({
  useAddToLayout: () => hook.value,
}));

function entry(id: string, name: string): LayoutEntry {
  return { ...createTestLibrary(layoutId(id)).entries[0], name };
}

function state(overrides: Partial<AddToLayout> = {}): AddToLayout {
  return {
    placeable: true,
    needsName: false,
    suggestedName: 'Pen cup',
    busy: false,
    layoutName: 'Kitchen drawer',
    inLayout: 0,
    otherLayouts: [],
    add: vi.fn(async () => {}),
    show: vi.fn(),
    ...overrides,
  };
}

const addButton = () => screen.getByRole('button', { name: 'Add to "Kitchen drawer"' });
const openMenu = () => fireEvent.click(screen.getByRole('button', { name: 'Choose a layout' }));

describe('AddToLayoutButton', () => {
  beforeEach(() => {
    hook.value = state();
  });

  it('adds to the open layout on a click', () => {
    render(<AddToLayoutButton />);
    fireEvent.click(addButton());
    expect(hook.value?.add).toHaveBeenCalledWith({ kind: 'open' });
  });

  it('shows nothing for a design that cannot go in a layout', () => {
    hook.value = state({ placeable: false });
    const { container } = render(<AddToLayoutButton />);
    expect(container).toBeEmptyDOMElement();
  });

  it('counts the bins already in the layout', () => {
    hook.value = state({ inLayout: 2 });
    render(<AddToLayoutButton />);
    expect(addButton()).toHaveAccessibleDescription('· 2 in "Kitchen drawer"');
  });

  it('asks for a name first, with the suggestion, and sends under the name given', () => {
    hook.value = state({ needsName: true, suggestedName: '2×1 bin' });
    render(<AddToLayoutButton />);
    fireEvent.click(addButton());
    const field = screen.getByRole('textbox', { name: 'Design name' });
    expect(field).toHaveValue('2×1 bin');
    expect(hook.value.add).not.toHaveBeenCalled();

    fireEvent.change(field, { target: { value: '  Pen cup  ' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save and add' }));
    expect(hook.value.add).toHaveBeenCalledWith({ kind: 'open' }, 'Pen cup');
    expect(screen.queryByRole('textbox', { name: 'Design name' })).toBeNull();
  });

  it('keeps Save and add off for an empty name, and Cancel sends nothing', () => {
    hook.value = state({ needsName: true });
    render(<AddToLayoutButton />);
    fireEvent.click(addButton());
    fireEvent.change(screen.getByRole('textbox', { name: 'Design name' }), {
      target: { value: '   ' },
    });
    expect(screen.getByRole('button', { name: 'Save and add' })).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(hook.value.add).not.toHaveBeenCalled();
  });

  it('gives focus back to the button that opened the prompt when it closes', () => {
    hook.value = state({ needsName: true, otherLayouts: [entry('desk', 'Desk')] });
    render(<AddToLayoutButton />);
    fireEvent.click(addButton());
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(addButton()).toHaveFocus();

    openMenu();
    fireEvent.click(screen.getByRole('menuitem', { name: 'Desk' }));
    fireEvent.keyDown(screen.getByRole('textbox', { name: 'Design name' }), { key: 'Escape' });
    expect(screen.queryByRole('textbox', { name: 'Design name' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Choose a layout' })).toHaveFocus();
  });

  it('lists the other layouts and New layout, and adds to the one chosen', () => {
    hook.value = state({ otherLayouts: [entry('garage', 'Garage'), entry('desk', 'Desk')] });
    render(<AddToLayoutButton />);
    openMenu();
    expect(screen.getAllByRole('menuitem').map((item) => item.textContent)).toEqual([
      'Garage',
      'Desk',
      'New layout',
    ]);
    fireEvent.click(screen.getByRole('menuitem', { name: 'Desk' }));
    expect(hook.value.add).toHaveBeenCalledWith({ kind: 'layout', id: 'desk' });

    openMenu();
    fireEvent.click(screen.getByRole('menuitem', { name: 'New layout' }));
    expect(hook.value.add).toHaveBeenCalledWith({ kind: 'new' });
  });

  it('offers no Show in layout while the design is not in the layout', () => {
    render(<AddToLayoutButton />);
    openMenu();
    expect(screen.queryByRole('menuitem', { name: 'Show in layout' })).toBeNull();
  });

  it('shows the bins in the layout from the menu', () => {
    hook.value = state({ inLayout: 1 });
    render(<AddToLayoutButton />);
    openMenu();
    fireEvent.click(screen.getByRole('menuitem', { name: 'Show in layout' }));
    expect(hook.value.show).toHaveBeenCalledOnce();
  });

  it('stays off while a send runs', () => {
    hook.value = state({ busy: true });
    render(<AddToLayoutButton />);
    expect(addButton()).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Choose a layout' })).toBeDisabled();
  });
});
