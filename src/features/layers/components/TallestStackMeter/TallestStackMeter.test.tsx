import { afterEach, describe, it, expect, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { useAskAiEntry } from '@/shared/askAi/askAiEntry';
import { TallestStackMeter } from './TallestStackMeter';

afterEach(() => {
  useAskAiEntry.setState({ ask: null });
});

describe('TallestStackMeter', () => {
  it('shows the tallest stack against the drawer', () => {
    render(<TallestStackMeter tallest={9} drawerHeight={12} />);
    expect(screen.getByText('Tallest stack')).toBeInTheDocument();
    expect(screen.getByText('9/12u')).toBeInTheDocument();
    const bar = screen.getByRole('progressbar', { name: 'Tallest stack' });
    expect(bar).toHaveAttribute('aria-valuenow', '9');
    expect(bar).toHaveAttribute('aria-valuemax', '12');
    expect(screen.queryByText(/taller than the drawer/)).not.toBeInTheDocument();
  });

  it('warns by how much a stack passes the drawer', () => {
    render(<TallestStackMeter tallest={13.5} drawerHeight={12} />);
    expect(screen.getByText('1.5u taller than the drawer')).toBeInTheDocument();
    expect(screen.getByText('13.5/12u')).toHaveClass('text-warning');
    const bar = screen.getByRole('progressbar', { name: 'Tallest stack' });
    expect(bar).toHaveAttribute('aria-valuenow', '12');
    expect(bar).toHaveAttribute('aria-valuetext', '13.5/12u');
  });

  it('offers the checks to Ask AI only when a stack passes the drawer', () => {
    const ask = vi.fn();
    useAskAiEntry.setState({ ask });
    const { rerender } = render(<TallestStackMeter tallest={9} drawerHeight={12} />);
    expect(screen.queryByRole('button', { name: 'Ask AI' })).not.toBeInTheDocument();
    rerender(<TallestStackMeter tallest={13.5} drawerHeight={12} />);
    fireEvent.click(screen.getByRole('button', { name: 'Ask AI' }));
    expect(ask).toHaveBeenCalledWith({ way: 'warning', text: '/check' });
  });

  it('rounds a measured drawer height for display', () => {
    render(<TallestStackMeter tallest={0} drawerHeight={10.333333} />);
    expect(screen.getByText('0/10.33u')).toBeInTheDocument();
  });
});
