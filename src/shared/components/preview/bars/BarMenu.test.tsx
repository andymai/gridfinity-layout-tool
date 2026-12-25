import { act, fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { SegmentedControl } from '@/design-system/SegmentedControl/SegmentedControl';
import { BarMenu } from './BarMenu';

const show = (asSheet: boolean) =>
  render(
    <>
      <BarMenu form="inline" icon={null} label="Display" asSheet={asSheet}>
        <button type="button">Solid</button>
        <button type="button">Lines</button>
      </BarMenu>
      <button type="button">Elsewhere</button>
    </>
  );
const opener = () => screen.getByRole('button', { name: 'Display' });
const inside = (name: string) => screen.getByRole('button', { name });
const menu = () => screen.queryByRole('dialog', { name: 'Display' });

describe.each([
  ['card', false],
  ['sheet', true],
])('BarMenu as a %s', (_, asSheet) => {
  it('takes the keyboard in when it opens, and back to its button when it closes', () => {
    show(asSheet);
    expect(menu()).toBeNull();
    fireEvent.click(opener());
    expect(menu()).toBeInTheDocument();
    expect(opener()).toHaveAttribute('aria-expanded', 'true');
    expect(inside('Solid')).toHaveFocus();
    fireEvent.keyDown(inside('Solid'), { key: 'Escape' });
    expect(menu()).toBeNull();
    expect(opener()).toHaveFocus();
  });

  it('has the neutral controls of the 3D view, though it renders outside of it', () => {
    show(asSheet);
    fireEvent.click(opener());
    expect(inside('Solid').closest('[data-chrome="quiet"]')).not.toBeNull();
    expect(opener().closest('[data-chrome]')).toBeNull();
  });

  it('closes when the keyboard goes on to something else, and leaves it there', () => {
    show(asSheet);
    fireEvent.click(opener());
    act(() => inside('Lines').focus());
    expect(menu()).toBeInTheDocument();
    act(() => inside('Elsewhere').focus());
    expect(menu()).toBeNull();
    expect(inside('Elsewhere')).toHaveFocus();
  });

  it('closes at a second press of its button', () => {
    show(asSheet);
    fireEvent.click(opener());
    act(() => opener().focus());
    fireEvent.click(opener());
    expect(menu()).toBeNull();
  });

  it('keeps the Escape that closes it from what lies under it', () => {
    show(asSheet);
    const under = vi.fn((e: KeyboardEvent) => e.defaultPrevented);
    document.addEventListener('keydown', under);
    fireEvent.click(opener());
    fireEvent.keyDown(inside('Solid'), { key: 'Escape' });
    document.removeEventListener('keydown', under);
    expect(under).toHaveReturnedWith(true);
  });
});

it('puts the keyboard on the choice that is made, not on the first one', () => {
  render(
    <BarMenu form="inline" icon={null} label="Display" asSheet={false}>
      <SegmentedControl
        aria-label="Look"
        value="lines"
        onChange={vi.fn()}
        options={[
          { value: 'solid', label: 'Solid' },
          { value: 'lines', label: 'Lines' },
        ]}
      />
    </BarMenu>
  );
  fireEvent.click(opener());
  expect(screen.getByRole('radio', { name: 'Lines' })).toHaveFocus();
});

it('closes a sheet at a tap beside it', () => {
  show(true);
  fireEvent.click(opener());
  fireEvent.click(screen.getByTestId('sheet-backdrop'));
  expect(menu()).toBeNull();
});
