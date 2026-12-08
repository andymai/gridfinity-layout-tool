import { afterEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { ASK_AI_CHECK, useAskAiEntry } from '@/shared/askAi/askAiEntry';
import { AskAiLink } from './AskAiLink';

vi.mock('@/i18n', async () => await import('@/test/mocks/i18nEcho'));

afterEach(() => {
  useAskAiEntry.setState({ ask: null });
});

describe('AskAiLink', () => {
  it('puts its question in Ask AI, as a way in from a warning', () => {
    const ask = vi.fn();
    useAskAiEntry.setState({ ask });
    render(<AskAiLink question="My bin fails to build. What do I change?" />);
    fireEvent.click(screen.getByRole('button', { name: 'askAi.title' }));
    expect(ask).toHaveBeenCalledWith({
      way: 'warning',
      text: 'My bin fails to build. What do I change?',
    });
  });

  it('asks for the checks of the tool beside one of those checks', () => {
    const ask = vi.fn();
    useAskAiEntry.setState({ ask });
    render(<AskAiLink question={ASK_AI_CHECK} />);
    fireEvent.click(screen.getByRole('button', { name: 'askAi.title' }));
    expect(ask).toHaveBeenCalledWith({ way: 'warning', text: '/check' });
  });

  it('shows nothing while Ask AI does not show', () => {
    const { container } = render(<AskAiLink question={ASK_AI_CHECK} />);
    expect(container).toBeEmptyDOMElement();
  });
});
