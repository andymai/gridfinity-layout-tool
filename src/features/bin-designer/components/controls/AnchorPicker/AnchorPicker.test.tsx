import { useState } from 'react';
import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { AnchorPicker } from './AnchorPicker';
import type { TextAnchor } from '@/features/bin-designer/types';

function Controlled({ start }: { start: TextAnchor }) {
  const [value, setValue] = useState<TextAnchor>(start);
  return <AnchorPicker value={value} onChange={setValue} />;
}

describe('AnchorPicker', () => {
  it('renders all nine anchor points as one radio group', () => {
    render(<AnchorPicker value="center" onChange={vi.fn()} />);
    expect(screen.getAllByRole('radio')).toHaveLength(9);
  });

  it('marks only the active anchor as checked', () => {
    render(<AnchorPicker value="bottom-left" onChange={vi.fn()} />);
    const checked = screen
      .getAllByRole('radio')
      .filter((r) => r.getAttribute('aria-checked') === 'true');
    expect(checked).toHaveLength(1);
  });

  it('reports the picked anchor', async () => {
    const onChange = vi.fn();
    render(<AnchorPicker value="center" onChange={onChange} />);
    await userEvent.click(screen.getAllByRole('radio')[0]);
    expect(onChange).toHaveBeenCalledWith('top-left');
  });

  it('skips a pick of the anchor that is already set', async () => {
    const onChange = vi.fn();
    render(<AnchorPicker value="center" onChange={onChange} />);
    await userEvent.click(screen.getByRole('radio', { name: 'Center' }));
    expect(onChange).not.toHaveBeenCalled();
  });

  it('shows a caption above the grid and keeps its own accessible name', () => {
    render(
      <AnchorPicker
        value="center"
        onChange={vi.fn()}
        caption="Position"
        label="Lid text position"
      />
    );
    expect(screen.getByText('Position')).toBeVisible();
    expect(screen.getByRole('radiogroup', { name: 'Lid text position' })).toBeInTheDocument();
  });

  it('does not report while disabled', async () => {
    const onChange = vi.fn();
    render(<AnchorPicker value="center" onChange={onChange} disabled />);
    await userEvent.click(screen.getAllByRole('radio')[0]);
    expect(onChange).not.toHaveBeenCalled();
  });

  it('is one Tab stop, on the chosen point', async () => {
    render(
      <>
        <button type="button">before</button>
        <AnchorPicker value="right" onChange={vi.fn()} />
        <button type="button">after</button>
      </>
    );
    await userEvent.click(screen.getByRole('button', { name: 'before' }));
    await userEvent.tab();
    expect(screen.getByRole('radio', { name: 'Right' })).toHaveFocus();
    await userEvent.tab();
    expect(screen.getByRole('button', { name: 'after' })).toHaveFocus();
  });

  it('moves the point with the arrow keys, a row at a time up and down', async () => {
    render(<Controlled start="center" />);
    screen.getByRole('radio', { name: 'Center' }).focus();

    await userEvent.keyboard('{ArrowRight}');
    expect(screen.getByRole('radio', { name: 'Right' })).toHaveAttribute('aria-checked', 'true');
    expect(screen.getByRole('radio', { name: 'Right' })).toHaveFocus();

    await userEvent.keyboard('{ArrowUp}');
    expect(screen.getByRole('radio', { name: 'Top right' })).toHaveAttribute(
      'aria-checked',
      'true'
    );

    await userEvent.keyboard('{ArrowUp}');
    expect(screen.getByRole('radio', { name: 'Bottom right' })).toHaveAttribute(
      'aria-checked',
      'true'
    );
  });

  it('keeps left and right in the row, and up and down in the column, at each edge', async () => {
    render(<Controlled start="top-right" />);
    screen.getByRole('radio', { name: 'Top right' }).focus();
    const checked = (name: string) =>
      expect(screen.getByRole('radio', { name })).toHaveAttribute('aria-checked', 'true');

    await userEvent.keyboard('{ArrowRight}');
    checked('Top left');
    await userEvent.keyboard('{ArrowLeft}');
    checked('Top right');
    await userEvent.keyboard('{ArrowDown}{ArrowDown}{ArrowDown}');
    checked('Top right');
    await userEvent.keyboard('{ArrowDown}{ArrowDown}{ArrowLeft}{ArrowLeft}{ArrowLeft}');
    checked('Bottom right');
  });

  it('ignores the arrow keys while disabled', async () => {
    const onChange = vi.fn();
    render(<AnchorPicker value="center" onChange={onChange} disabled />);
    screen.getByRole('radio', { name: 'Center' }).focus();
    await userEvent.keyboard('{ArrowRight}');
    expect(onChange).not.toHaveBeenCalled();
  });
});
