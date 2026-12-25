import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import type { PartNumber } from '@/shared/components/preview/parts/PartNumbers';
import { PartNumbers } from '@/shared/components/preview/parts/PartNumbers';

const set = vi.fn<(mm: number) => string | null>();
const width: PartNumber = { label: 'Width (mm)', mm: 40.43, minMm: 5, maxMm: 75, stepMm: 0.5, set };
const depth: PartNumber = {
  label: 'Depth (mm)',
  mm: 81.1,
  lockedBecause: 'It needs a compartment beside it.',
};

beforeEach(() => set.mockReset().mockReturnValue(null));

const field = () => screen.getByRole('spinbutton', { name: 'Width (mm)' });
const type = (text: string): void => {
  fireEvent.focus(field());
  fireEvent.change(field(), { target: { value: text } });
};
const press = (name: string) => fireEvent.click(screen.getByRole('button', { name }));

it('takes a typed size, inside of what fits', () => {
  render(<PartNumbers numbers={[width]} />);
  type('30.25');
  fireEvent.keyDown(field(), { key: 'Enter' });
  expect(set).toHaveBeenLastCalledWith(30.25);
  type('900');
  fireEvent.keyDown(field(), { key: 'Enter' });
  expect(set).toHaveBeenLastCalledWith(75);
});

it('steps to round sizes, and no further than what fits', () => {
  const { rerender } = render(<PartNumbers numbers={[width]} />);
  press('Increase Width (mm)');
  expect(set).toHaveBeenLastCalledWith(40.5);
  press('Decrease Width (mm)');
  expect(set).toHaveBeenLastCalledWith(40);
  rerender(<PartNumbers numbers={[{ ...width, mm: 40.5 }]} />);
  press('Increase Width (mm)');
  expect(set).toHaveBeenLastCalledWith(41);
  rerender(<PartNumbers numbers={[{ ...width, mm: 74.8 }]} />);
  press('Increase Width (mm)');
  expect(set).toHaveBeenLastCalledWith(75);
});

it('steps where the size says, where only some sizes are allowed', () => {
  const stepped = (by: number): number => (by > 0 ? 1.2 : 0.6);
  render(<PartNumbers numbers={[{ ...width, mm: 0.8, minMm: 0.4, maxMm: 2.6, stepped }]} />);
  press('Increase Width (mm)');
  expect(set).toHaveBeenLastCalledWith(1.2);
});

it('says why the design refused a size, until another one holds', () => {
  set.mockReturnValueOnce('Too uneven.');
  render(<PartNumbers numbers={[width]} />);
  type('30');
  fireEvent.keyDown(field(), { key: 'Enter' });
  expect(screen.getByText('Too uneven.')).toBeVisible();
  expect(field()).toHaveValue(40.43);
  press('Increase Width (mm)');
  expect(screen.queryByText('Too uneven.')).toBeNull();
});

it('shows a size that is locked, and says why on a press', () => {
  render(<PartNumbers numbers={[width, depth]} />);
  const locked = screen.getByRole('button', { name: 'Depth (mm): 81.1' });
  expect(locked).toHaveAttribute('aria-expanded', 'false');
  fireEvent.click(locked);
  expect(locked).toHaveAttribute('aria-expanded', 'true');
  expect(locked).toHaveAccessibleName('Depth (mm): 81.1');
  expect(screen.getByRole('status')).toHaveTextContent('It needs a compartment beside it.');
  fireEvent.click(locked);
  expect(screen.queryByRole('status')).toBeNull();
});

it('keeps a typed size when the next press lands elsewhere', () => {
  render(<PartNumbers numbers={[width]} />);
  field().focus();
  type('30');
  fireEvent.pointerDown(field());
  expect(set).not.toHaveBeenCalled();
  fireEvent.pointerDown(document.body);
  expect(set).toHaveBeenCalledExactlyOnceWith(30);
  expect(field()).not.toHaveFocus();
});
