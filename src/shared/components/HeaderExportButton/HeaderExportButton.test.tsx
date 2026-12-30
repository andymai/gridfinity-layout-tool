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

  it('gives the reason in place of the hint when it is off', () => {
    render(
      <HeaderExportButton
        label="Export"
        onClick={vi.fn()}
        disabled
        title="Apply the change first"
      />
    );

    const button = screen.getByRole('button', { name: 'Export' });
    expect(button).toBeDisabled();
    expect(button).toHaveAttribute('title', 'Apply the change first');
  });

  it('runs its action', () => {
    const onClick = vi.fn();
    render(<HeaderExportButton label="Export" onClick={onClick} />);

    fireEvent.click(screen.getByRole('button', { name: 'Export' }));
    expect(onClick).toHaveBeenCalledOnce();
  });
});
