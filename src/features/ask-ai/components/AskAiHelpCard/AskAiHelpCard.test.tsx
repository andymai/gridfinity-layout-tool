import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { AskAiHelpCard } from './AskAiHelpCard';

describe('AskAiHelpCard', () => {
  it('lists the commands of the tool on screen and the keys, and closes', () => {
    const onClose = vi.fn();
    const { rerender } = render(<AskAiHelpCard mode="layout" onClose={onClose} />);
    const card = screen.getByRole('region', { name: 'What Ask AI can do here' });
    expect(card).toHaveTextContent('/new');
    expect(card).toHaveTextContent('/help');
    expect(card).toHaveTextContent('Shows the commands');
    rerender(<AskAiHelpCard mode="designer" onClose={onClose} />);
    expect(card).toHaveTextContent('ask it to change this bin');
    expect(screen.getByRole('button', { name: 'Close' })).toHaveClass(
      'pointer-coarse:min-h-[44px]',
      'pointer-coarse:min-w-[44px]'
    );
    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    expect(onClose).toHaveBeenCalledOnce();
  });

  it('comes into view when it opens, so a long chat does not hide it', () => {
    const scrollIntoView = vi.fn();
    Element.prototype.scrollIntoView = scrollIntoView;
    render(<AskAiHelpCard mode="layout" onClose={vi.fn()} />);
    expect(scrollIntoView).toHaveBeenCalledWith({ block: 'nearest' });
    Reflect.deleteProperty(Element.prototype, 'scrollIntoView');
  });
});
