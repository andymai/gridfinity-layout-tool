import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { trackEvent } from '@/shared/analytics/posthog';
import { AskAiRest } from './AskAiRest';

vi.mock('@/shared/analytics/posthog', () => ({ trackEvent: vi.fn() }));

const BACK = Date.parse('2026-12-09T00:00:00Z');
// The clock time of the test machine's zone: a UTC midnight is at a whole or part hour there.
const TIME = String.raw`\d{1,2}:\d{2}\s[AP]M`;

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'], now: Date.UTC(2027, 0, 2) });
});
afterEach(() => {
  vi.useRealTimers();
});

describe('AskAiRest', () => {
  it("says that all makers used today's share of the monthly budget, and when it is back", () => {
    render(<AskAiRest rest={{ own: false, limit: null, backAt: BACK }} />);
    const block = screen.getByRole('status');
    expect(block).toHaveTextContent("Ask AI used today's share of its monthly budget.");
    expect(block).toHaveTextContent(new RegExp(`It is back at ${TIME}\\.`));
    expect(block).not.toHaveTextContent('Each maker');
    expect(block).not.toHaveTextContent('You can ask again');
  });

  it('says that this maker used the day, how many questions a day holds, and when the next starts', () => {
    render(<AskAiRest rest={{ own: true, limit: 15, backAt: BACK }} />);
    const block = screen.getByRole('status');
    expect(block).toHaveTextContent('You reached your limit of questions for today.');
    expect(block).toHaveTextContent('Each maker can ask 15 questions a day.');
    expect(block).toHaveTextContent(new RegExp(`You can ask again at ${TIME}\\.`));
    expect(block).not.toHaveTextContent('monthly budget');
  });

  it('leaves out a count and a time that the server did not give', () => {
    const { rerender } = render(<AskAiRest rest={{ own: true, limit: null, backAt: null }} />);
    expect(screen.getByRole('status')).toHaveTextContent(
      'You reached your limit of questions for today.'
    );
    expect(screen.getByRole('status')).not.toHaveTextContent(/Each maker|ask again|back at/);
    rerender(<AskAiRest rest={{ own: true, limit: 1, backAt: null }} />);
    expect(screen.getByRole('status')).toHaveTextContent('Each maker can ask 1 question a day.');
    rerender(<AskAiRest rest={null} />);
    expect(screen.getByRole('status')).toHaveTextContent(
      "Ask AI used today's share of its monthly budget."
    );
    expect(screen.getByRole('status')).not.toHaveTextContent(/back at/);
  });

  it('takes the keyboard focus that the question field left, and no focus that is in use', () => {
    const first = render(<AskAiRest rest={null} />);
    expect(screen.getByRole('status')).toHaveFocus();
    first.unmount();
    render(
      <>
        <button type="button">Bin label</button>
        <AskAiRest rest={null} />
      </>
    );
    expect(screen.getByRole('status')).toHaveFocus();
    screen.getByRole('button', { name: 'Bin label' }).focus();
    render(<AskAiRest rest={null} />);
    expect(screen.getByRole('button', { name: 'Bin label' })).toHaveFocus();
  });

  it('links to the docs, and says who pays with a link to Ko-fi', () => {
    render(<AskAiRest rest={null} />);
    const docs = screen.getByRole('link', { name: 'Search the docs' });
    expect(docs).toHaveAttribute('href', '/docs');
    expect(docs).toHaveAttribute('target', '_blank');
    expect(screen.getByText(/Supporters pay for Ask AI\./)).toBeInTheDocument();
    const kofi = screen.getByRole('link', { name: 'Support on Ko-fi' });
    expect(kofi).toHaveAttribute('href', expect.stringContaining('ko-fi.com'));
    expect(kofi).toHaveAttribute('target', '_blank');
    expect(kofi).toHaveAttribute('rel', 'noopener noreferrer');
    expect(trackEvent).not.toHaveBeenCalled();
    fireEvent.click(kofi);
    expect(trackEvent).toHaveBeenCalledWith('kofi_clicked', { source: 'ask_ai_rest' });
  });

  it('offers credits for both kinds of rest, outside the status and above the Ko-fi link', () => {
    const { rerender } = render(<AskAiRest rest={null} />);
    const buy = screen.getByRole('button', { name: 'Buy 25 credits' });
    expect(screen.getByRole('status')).not.toContainElement(buy);
    const kofi = screen.getByRole('link', { name: 'Support on Ko-fi' });
    expect(buy.compareDocumentPosition(kofi)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
    rerender(<AskAiRest rest={{ own: true, limit: 15, backAt: BACK }} />);
    expect(screen.getByRole('button', { name: 'Buy 25 credits' })).toBeInTheDocument();
  });

  it('makes no offer after it ends', () => {
    vi.setSystemTime(Date.UTC(2027, 0, 16));
    render(<AskAiRest rest={null} />);
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Support on Ko-fi' })).toBeInTheDocument();
  });
});
