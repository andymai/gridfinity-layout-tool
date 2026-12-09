import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import { SaveStatusIndicator } from './SaveStatusIndicator';

describe('SaveStatusIndicator', () => {
  it('returns null when status is idle', () => {
    const { container } = render(<SaveStatusIndicator status="idle" />);
    expect(container.innerHTML).toBe('');
  });

  it('renders saving text', () => {
    render(<SaveStatusIndicator status="saving" />);
    expect(screen.getByText(/saving/i)).toBeInTheDocument();
  });

  it('renders saved text', () => {
    render(<SaveStatusIndicator status="saved" />);
    expect(screen.getByText(/saved/i)).toBeInTheDocument();
  });

  it('renders error text', () => {
    render(<SaveStatusIndicator status="error" />);
    expect(screen.getByText(/save failed/i)).toBeInTheDocument();
  });

  it('shows the text on a wide screen and keeps it for screen readers below', () => {
    render(<SaveStatusIndicator status="saved" />);
    expect(screen.getByText(/saved/i)).toHaveClass('sr-only', 'min-[1680px]:not-sr-only');
  });

  describe('hold', () => {
    it('keeps a box for each status while idle, with no status and no text', () => {
      const { container } = render(<SaveStatusIndicator status="idle" hold />);
      expect(screen.queryByRole('status')).toBeNull();
      expect(container.textContent).toBe('');
      const sizers = [...container.querySelectorAll('[aria-hidden="true"]')];
      expect(sizers).toHaveLength(3);
      for (const sizer of sizers) expect(sizer).toHaveClass('invisible', 'px-1', 'mr-1');
      expect(
        sizers.map((sizer) => sizer.querySelector('[data-label]')?.getAttribute('data-label'))
      ).toEqual(['Saving...', 'Saved', 'Save failed']);
    });

    it('shows the status one time, in the same cell as the boxes', () => {
      const { container } = render(<SaveStatusIndicator status="saved" hold />);
      expect(screen.getAllByText(/saved/i)).toHaveLength(1);
      expect(screen.getByRole('status').parentElement).toBe(container.firstElementChild);
      expect(container.firstElementChild).toHaveClass('grid', '[&>*]:col-start-1');
    });

    it('keeps no label room in compact mode', () => {
      const { container } = render(<SaveStatusIndicator status="idle" hold compact />);
      expect(container.querySelector('[data-label]')).toBeNull();
    });
  });

  it('omits text in compact mode', () => {
    render(<SaveStatusIndicator status="saving" compact />);
    expect(screen.queryByText(/saving/i)).not.toBeInTheDocument();
  });

  it('has status role for accessibility', () => {
    render(<SaveStatusIndicator status="saved" />);
    expect(screen.getByRole('status')).toBeInTheDocument();
  });
});
