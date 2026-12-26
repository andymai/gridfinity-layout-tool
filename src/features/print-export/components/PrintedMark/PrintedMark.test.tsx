import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { PrintedMark } from '@/features/print-export/components';

describe('PrintedMark', () => {
  it('shows how many of the row are printed', () => {
    render(<PrintedMark printed={1} total={3} onToggle={vi.fn()} />);
    const button = screen.getByRole('button', { name: 'Mark these bins printed' });
    expect(button).toHaveTextContent('1/3');
    expect(button).toHaveAttribute('aria-pressed', 'false');
  });

  it('offers to unmark a row that is all printed', () => {
    render(<PrintedMark printed={2} total={2} onToggle={vi.fn()} />);
    const button = screen.getByRole('button', { name: 'Mark these bins not printed' });
    expect(button).toHaveAttribute('aria-pressed', 'true');
  });

  it('toggles without the click reaching the row', () => {
    const onToggle = vi.fn();
    const onRowClick = vi.fn();
    render(
      <div role="button" tabIndex={0} onClick={onRowClick} onKeyDown={onRowClick}>
        <PrintedMark printed={0} total={2} onToggle={onToggle} />
      </div>
    );
    const mark = screen.getByRole('button', { name: 'Mark these bins printed' });
    fireEvent.click(mark);
    fireEvent.keyDown(mark, { key: 'Enter' });
    expect(onToggle).toHaveBeenCalledTimes(1);
    expect(onRowClick).not.toHaveBeenCalled();
  });
});
