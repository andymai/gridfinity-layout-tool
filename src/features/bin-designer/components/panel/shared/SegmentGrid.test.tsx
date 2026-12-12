import { describe, it, expect, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { SegmentGrid } from './SegmentGrid';

const OPTIONS = [
  { value: 'a', label: 'Alpha' },
  { value: 'b', label: 'Beta' },
  { value: 'c', label: 'Gamma', disabled: true },
] as const;

describe('SegmentGrid', () => {
  it('marks only the current value as checked', () => {
    render(<SegmentGrid aria-label="Pick" value="b" onChange={() => {}} options={OPTIONS} />);
    expect(screen.getByRole('radio', { name: 'Alpha' })).toHaveAttribute('aria-checked', 'false');
    expect(screen.getByRole('radio', { name: 'Beta' })).toHaveAttribute('aria-checked', 'true');
  });

  it('reports a newly picked value and respects disabled options', async () => {
    const onChange = vi.fn();
    render(<SegmentGrid aria-label="Pick" value="a" onChange={onChange} options={OPTIONS} />);
    await userEvent.click(screen.getByRole('radio', { name: 'Beta' }));
    expect(onChange).toHaveBeenCalledWith('b');
    expect(screen.getByRole('radio', { name: 'Gamma' })).toBeDisabled();
  });

  it('treats re-picking the current option as a no-op', async () => {
    const onChange = vi.fn();
    render(<SegmentGrid aria-label="Pick" value="a" onChange={onChange} options={OPTIONS} />);
    await userEvent.click(screen.getByRole('radio', { name: 'Alpha' }));
    expect(onChange).not.toHaveBeenCalled();
  });

  it('moves selection with arrows and Home/End, skipping disabled options', async () => {
    const onChange = vi.fn();
    render(<SegmentGrid aria-label="Pick" value="a" onChange={onChange} options={OPTIONS} />);
    const alpha = screen.getByRole('radio', { name: 'Alpha' });
    alpha.focus();
    await userEvent.keyboard('{ArrowRight}');
    expect(onChange).toHaveBeenLastCalledWith('b');
    await userEvent.keyboard('{End}');
    expect(onChange).toHaveBeenLastCalledWith('b');
  });
});

function stubWidths(
  element: Element | null,
  widths: { offsetWidth?: number; clientWidth?: number }
): void {
  if (!element) throw new Error('expected an element to stub');
  for (const [property, width] of Object.entries(widths)) {
    Object.defineProperty(element, property, { get: () => width, configurable: true });
  }
}

describe('SegmentGrid column fit', () => {
  const WIDE = [
    { value: 'a', label: 'Alpha' },
    { value: 'b', label: 'Beta' },
    { value: 'c', label: 'Gamma' },
  ] as const;

  function renderMeasured(groupWidth: number, cellWidth: number, columns: 2 | 3 = 3) {
    const onChange = vi.fn();
    const ui = () => (
      <SegmentGrid
        aria-label="Pick"
        value="a"
        onChange={onChange}
        options={WIDE}
        columns={columns}
      />
    );
    const utils = render(ui());
    const group = screen.getByRole('radiogroup');
    const probe = group.querySelector('[data-measure]');
    if (!probe) throw new Error('probe not rendered');
    stubWidths(group, { offsetWidth: groupWidth, clientWidth: groupWidth });
    for (const cell of Array.from(probe.children)) stubWidths(cell, { offsetWidth: cellWidth });
    utils.rerender(ui());
    return { group, onChange };
  }

  it('uses fewer columns when a label does not fit', () => {
    const { group } = renderMeasured(200, 80);
    expect(group.className).toContain('grid-cols-2');
    expect(group.className).not.toContain('grid-cols-3');
  });

  it('drops to one column when no two labels fit side by side', () => {
    const { group } = renderMeasured(150, 80);
    expect(group.className).toContain('grid-cols-1');
  });

  it('never uses more columns than its columns prop', () => {
    const { group } = renderMeasured(1000, 40, 2);
    expect(group.className).toContain('grid-cols-2');
  });

  it('keeps arrow and Home/End navigation after it drops columns', () => {
    const { onChange } = renderMeasured(150, 80);
    screen.getByRole('radio', { name: 'Alpha' }).focus();
    fireEvent.keyDown(screen.getByRole('radio', { name: 'Alpha' }), { key: 'ArrowDown' });
    expect(onChange).toHaveBeenLastCalledWith('b');
    fireEvent.keyDown(screen.getByRole('radio', { name: 'Alpha' }), { key: 'End' });
    expect(onChange).toHaveBeenLastCalledWith('c');
    expect(screen.getAllByRole('radio')).toHaveLength(3);
  });
});
