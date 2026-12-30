import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { ExportNotReadyNotice } from './ExportNotReadyNotice';

describe('ExportNotReadyNotice', () => {
  it('shows a message alone', () => {
    render(<ExportNotReadyNotice message="Draw a bin first" />);
    expect(screen.getByText('Draw a bin first')).toBeInTheDocument();
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });

  it('holds a button back while it takes no click, or while it runs', () => {
    render(
      <ExportNotReadyNotice
        message="Not applied yet"
        actions={[
          { label: 'Apply', onClick: null, primary: true },
          { label: 'Create', onClick: vi.fn(), busy: true },
          { label: 'Discard', onClick: vi.fn() },
        ]}
      />
    );
    expect(screen.getByRole('button', { name: 'Apply' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Create' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Discard' })).toBeEnabled();
  });
});
