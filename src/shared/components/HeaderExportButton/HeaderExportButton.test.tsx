import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { HeaderExportButton } from './HeaderExportButton';

describe('HeaderExportButton', () => {
  it('shows its word with no width that hides it', () => {
    render(<HeaderExportButton label="Export bin as STL" onClick={vi.fn()} />);

    const word = screen.getByText('Export');
    for (let el: Element | null = word; el && el.tagName !== 'BODY'; el = el.parentElement) {
      expect(el).not.toHaveClass('hidden');
    }
  });

  it('says what the click gives', () => {
    render(<HeaderExportButton label="Export bin as STL" onClick={vi.fn()} />);

    expect(screen.getByRole('button', { name: 'Export bin as STL' })).toHaveAttribute(
      'title',
      'Download files for your 3D printer'
    );
  });

  it.each([false, true])('runs its action, also during an export (%s)', (busy) => {
    const onClick = vi.fn();
    render(<HeaderExportButton label="Export" onClick={onClick} busy={busy} />);

    fireEvent.click(screen.getByRole('button', { name: 'Export' }));
    expect(onClick).toHaveBeenCalledOnce();
  });
});
