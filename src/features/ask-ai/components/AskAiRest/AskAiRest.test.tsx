import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { trackEvent } from '@/shared/analytics/posthog';
import { noteSupporter } from '@/shared/supporter';
import { restTime } from '@/shared/utils/restTime';
import { resetAllStores } from '@/test/testUtils';
import { useAskAiStore } from '../../store/askAiStore';
import { AskAiRest } from './AskAiRest';

vi.mock('@/shared/analytics/posthog', () => ({ trackEvent: vi.fn() }));

const BACK = Date.parse('2026-12-09T00:00:00Z');
// The clock time of the test machine's zone: a UTC midnight is at a whole or part hour there.
const TIME = String.raw`\d{1,2}:\d{2}\s[AP]M`;

// The matcher reads the no-break space of the time as a plain one.
const clock = (at: number): string => restTime('en', at).replace('\u00A0', ' ');

describe('AskAiRest', () => {
  beforeEach(() => {
    resetAllStores();
    useAskAiStore.setState({ credits: null });
  });

  it('offers credits only while they are on sale and pay for a question', () => {
    const buy = () => screen.queryByRole('button', { name: 'Buy 25 credits' });
    render(<AskAiRest tool="layout" rest={null} />);
    expect(buy()).not.toBeInTheDocument();
    act(() => useAskAiStore.setState({ credits: { onSale: true, left: 0, open: true } }));
    expect(buy()).toBeInTheDocument();
    act(() => useAskAiStore.setState({ credits: { onSale: true, left: 9, open: false } }));
    expect(buy()).not.toBeInTheDocument();
  });

  it("says that all makers used today's share of the monthly budget, and when it is back", () => {
    render(<AskAiRest tool="layout" rest={{ own: false, limit: null, backAt: BACK }} />);
    const block = screen.getByRole('status');
    expect(block).toHaveTextContent("Ask AI used today's share of its monthly budget.");
    expect(block).toHaveTextContent(new RegExp(`It is back at ${TIME}\\.`));
    expect(block).not.toHaveTextContent('Each maker');
    expect(block).not.toHaveTextContent('You can ask again');
  });

  it('says that this maker used the day, how many questions a day holds, and when the next starts', () => {
    render(<AskAiRest tool="layout" rest={{ own: true, limit: 15, backAt: BACK }} />);
    const block = screen.getByRole('status');
    expect(block).toHaveTextContent('You reached your limit of questions for today.');
    expect(block).toHaveTextContent('Each maker can ask 15 questions a day.');
    expect(block).toHaveTextContent(new RegExp(`You can ask again at ${TIME}\\.`));
    expect(block).not.toHaveTextContent('monthly budget');
  });

  it('names no count of free questions to a Supporter', () => {
    noteSupporter({ supporter: { until: '2999-01-01T00:00:00.000Z' } }, 'questions');
    render(<AskAiRest tool="layout" rest={{ own: true, limit: 55, backAt: BACK }} />);
    const block = screen.getByRole('status');
    expect(block).toHaveTextContent(new RegExp(`You can ask again at ${TIME}\\.`));
    expect(block).not.toHaveTextContent('Each maker');
  });

  it('names the refill of a Supporter when it comes before the new day, and not when it is later', () => {
    // Ahead of the clock: a refill that is over counts as one more question.
    const day = Date.now() + 4 * 3_600_000;
    const refill = day - 3 * 3_600_000;
    const supporter = (moreAt: number) => ({
      until: '2999-01-01T00:00:00.000Z',
      allowance: { usedPercent: 99, left: 0, moreAt: new Date(moreAt).toISOString() },
    });
    const again = (at: number): string => `You can ask again at ${clock(at)}.`;
    noteSupporter({ supporter: supporter(refill) }, 'questions');
    render(<AskAiRest tool="layout" rest={{ own: true, limit: 55, backAt: day }} />);
    expect(screen.getByRole('status')).toHaveTextContent(again(refill));
    act(() => noteSupporter({ supporter: supporter(day + 3_600_000) }, 'questions'));
    expect(screen.getByRole('status')).toHaveTextContent(again(day));
  });

  it('names only the day for a rest of all makers, which the refill does not end', () => {
    const day = Date.now() + 4 * 3_600_000;
    const moreAt = new Date(day - 3 * 3_600_000).toISOString();
    const allowance = { usedPercent: 99, left: 0, moreAt };
    noteSupporter({ supporter: { until: '2999-01-01T00:00:00.000Z', allowance } }, 'questions');
    render(<AskAiRest tool="layout" rest={{ own: false, limit: null, backAt: day }} />);
    expect(screen.getByRole('status')).toHaveTextContent(`It is back at ${clock(day)}.`);
  });

  it('leaves out a count and a time that the server did not give', () => {
    const { rerender } = render(
      <AskAiRest tool="layout" rest={{ own: true, limit: null, backAt: null }} />
    );
    expect(screen.getByRole('status')).toHaveTextContent(
      'You reached your limit of questions for today.'
    );
    expect(screen.getByRole('status')).not.toHaveTextContent(/Each maker|ask again|back at/);
    rerender(<AskAiRest tool="layout" rest={{ own: true, limit: 1, backAt: null }} />);
    expect(screen.getByRole('status')).toHaveTextContent('Each maker can ask 1 question a day.');
    rerender(<AskAiRest tool="layout" rest={null} />);
    expect(screen.getByRole('status')).toHaveTextContent(
      "Ask AI used today's share of its monthly budget."
    );
    expect(screen.getByRole('status')).not.toHaveTextContent(/back at/);
  });

  it('takes the keyboard focus that the question field left, and no focus that is in use', () => {
    const first = render(<AskAiRest tool="layout" rest={null} />);
    expect(screen.getByRole('status')).toHaveFocus();
    first.unmount();
    render(
      <>
        <button type="button">Bin label</button>
        <AskAiRest tool="layout" rest={null} />
      </>
    );
    expect(screen.getByRole('status')).toHaveFocus();
    screen.getByRole('button', { name: 'Bin label' }).focus();
    render(<AskAiRest tool="layout" rest={null} />);
    expect(screen.getByRole('button', { name: 'Bin label' })).toHaveFocus();
  });

  it('links to the docs, and says who pays with a link to Ko-fi', () => {
    render(<AskAiRest tool="layout" rest={null} />);
    const docs = screen.getByRole('link', { name: 'Search the docs' });
    expect(docs).toHaveAttribute('href', '/docs');
    expect(docs).toHaveAttribute('target', '_blank');
    expect(screen.getByRole('status')).toHaveTextContent('Supporters pay for the free questions.');
    const kofi = screen.getByRole('link', { name: 'Support on Ko-fi' });
    expect(kofi).toHaveAttribute('href', expect.stringContaining('ko-fi.com'));
    expect(kofi).toHaveAttribute('target', '_blank');
    expect(kofi).toHaveAttribute('rel', 'noopener noreferrer');
    expect(trackEvent).not.toHaveBeenCalled();
    fireEvent.click(kofi);
    expect(trackEvent).toHaveBeenCalledWith('kofi_clicked', { source: 'ask_ai_rest' });
  });
});
