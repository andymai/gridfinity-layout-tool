import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, within, waitFor } from '@testing-library/react';
import type { Exchange } from '@/agent/client/session';
import { useHistoryStore } from '@/core/cqrs/undo/historyStore';
import { createTestLayout } from '@/test/testUtils';
import { useAskAiDecisions } from '../../store/askAiDecisions';
import { AskAiAnswer } from './AskAiAnswer';

const exchange = (extra: Partial<Exchange> = {}): Exchange => ({
  id: 1,
  question: 'Where is half-grid mode?',
  page: 'app/layout',
  text: 'Turn on [[ui:Half-grid mode]], then [read more](/docs/layouts/half-grid).',
  thinking: '',
  steps: [
    {
      id: 's',
      kind: 'read',
      state: 'done',
      label: 'Reading Layouts › Half grid',
      key: 'readPage',
      vars: { group: 'Layouts', title: 'Half grid' },
    },
  ],
  plans: {},
  status: 'done',
  request: null,
  personal: false,
  notice: null,
  applied: false,
  traceId: '00000000-0000-4000-8000-000000000001',
  feedback: null,
  stored: true,
  ...extra,
});

const props = {
  last: true,
  plans: {},
  onShowMe: vi.fn(),
  onAnswer: vi.fn(),
  onRetry: vi.fn(),
  onFeedback: vi.fn(() => Promise.resolve(true)),
  onOpenPlan: vi.fn(),
};

describe('the effort of an answer', () => {
  const effort = { onMoreEffort: vi.fn(), onShowEffort: vi.fn() };
  const more = () => screen.queryByRole('button', { name: 'Try with more effort' });
  const needed = () => screen.queryByRole('button', { name: 'This one needed more effort.' });

  it('says that Quick answered in place of Standard, unless the panel said it before', () => {
    const text = 'Quick answered this, because Medium is used up.';
    const of = (extra: Parameters<typeof exchange>[0]) =>
      render(<AskAiAnswer {...props} exchange={exchange(extra)} />);
    const standard = { level: 'standard' } as const;
    const { rerender } = of({ asked: standard, level: { on: 'quick' } });
    expect(screen.getByText(text)).toBeInTheDocument();
    for (const extra of [
      { asked: { ...standard, told: true }, level: { on: 'quick' } },
      { asked: standard, level: { on: 'standard' } },
      { asked: { level: 'quick' }, level: { on: 'quick' } },
      { asked: standard, level: { on: 'quick' }, status: 'streaming' },
      { level: { on: 'quick' } },
    ] as const) {
      rerender(<AskAiAnswer {...props} exchange={exchange(extra)} />);
      expect(screen.queryByText(text)).not.toBeInTheDocument();
    }
  });

  it('offers more effort under the newest answer of Quick only', () => {
    const quick = exchange({ level: { on: 'quick' } });
    const { rerender } = render(<AskAiAnswer {...props} {...effort} exchange={quick} />);
    fireEvent.click(more() as HTMLElement);
    expect(effort.onMoreEffort).toHaveBeenCalledOnce();
    expect(needed()).not.toBeInTheDocument();
    for (const [last, shown] of [
      [false, quick],
      [true, exchange({ level: { on: 'standard' } })],
      [true, exchange()],
      [true, exchange({ level: { on: 'quick' }, applied: true })],
      [true, exchange({ level: { on: 'quick' }, status: 'stopped' })],
    ] as const) {
      rerender(<AskAiAnswer {...props} {...effort} last={last} exchange={shown} />);
      expect(more()).not.toBeInTheDocument();
    }
    rerender(<AskAiAnswer {...props} exchange={quick} />);
    expect(more()).not.toBeInTheDocument();
  });

  it('says that Standard took over, and opens the menu that explains it', () => {
    const { rerender } = render(
      <AskAiAnswer
        {...props}
        {...effort}
        exchange={exchange({ level: { on: 'standard', stepUp: 'refused' } })}
      />
    );
    fireEvent.click(needed() as HTMLElement);
    expect(effort.onShowEffort).toHaveBeenCalledOnce();
    for (const stepUp of ['asked', 'failed'] as const) {
      const other = exchange({ level: { on: 'standard', stepUp } });
      rerender(<AskAiAnswer {...props} {...effort} exchange={other} />);
      expect(needed()).not.toBeInTheDocument();
    }
  });
});

describe('a Deep question that a lower level answered', () => {
  const tomorrow = new Date(Date.now() + 86_400_000);
  const until = new Date(tomorrow.setHours(16, 5, 0, 0)).toISOString();
  const deep = { level: 'deep' } as const;

  it('says which level answered, and when Deep has enough again', () => {
    const lowered = { from: 'deep', until } as const;
    const { rerender } = render(
      <AskAiAnswer
        {...props}
        exchange={exchange({ asked: deep, level: { on: 'standard', lowered } })}
      />
    );
    expect(
      screen.getByText('Answered on Medium: not enough AI left for Deep until 4:05 PM.')
    ).toBeInTheDocument();
    rerender(
      <AskAiAnswer
        {...props}
        exchange={exchange({ asked: deep, level: { on: 'quick', lowered } })}
      />
    );
    expect(
      screen.getByText('Answered on Quick: not enough AI left for Deep until 4:05 PM.')
    ).toBeInTheDocument();
  });

  it('names no time that is over, as under an answer of another day', () => {
    const lowered = { from: 'deep', until: new Date(Date.now() - 1000).toISOString() } as const;
    const level = { on: 'standard', lowered } as const;
    render(<AskAiAnswer {...props} exchange={exchange({ asked: deep, level })} />);
    expect(
      screen.getByText('Answered on Medium: not enough AI left for Deep.')
    ).toBeInTheDocument();
  });

  it('names no time when the server names none', () => {
    const level = { on: 'standard', lowered: { from: 'deep' } } as const;
    render(<AskAiAnswer {...props} exchange={exchange({ asked: deep, level })} />);
    expect(
      screen.getByText('Answered on Medium: not enough AI left for Deep.')
    ).toBeInTheDocument();
  });

  it('says it under an older answer too, and not while the answer still comes', () => {
    const level = { on: 'standard', lowered: { from: 'deep' } } as const;
    const text = 'Answered on Medium: not enough AI left for Deep.';
    const { rerender } = render(
      <AskAiAnswer {...props} last={false} exchange={exchange({ asked: deep, level })} />
    );
    expect(screen.getByText(text)).toBeInTheDocument();
    rerender(
      <AskAiAnswer {...props} exchange={exchange({ asked: deep, level, status: 'streaming' })} />
    );
    expect(screen.queryByText(text)).not.toBeInTheDocument();
  });

  it('says nothing for an answer on the level that it asked for', () => {
    render(<AskAiAnswer {...props} exchange={exchange({ asked: deep, level: { on: 'deep' } })} />);
    expect(screen.queryByText(/not enough AI left/)).not.toBeInTheDocument();
  });
});

describe('AskAiAnswer', () => {
  it('keeps a change that a new question passed, in place of the stop notice', () => {
    const passed = {
      call: { id: 'toolu_a', name: 'rename_item', input: {} },
      title: 'Rename two bins',
      data: { tool: 'rename' },
    };
    const onReview = vi.fn();
    const stopped = exchange({ text: '', status: 'stopped', passed });
    const { rerender } = render(
      <AskAiAnswer {...props} last={false} exchange={stopped} onReview={onReview} />
    );
    expect(screen.getByText('Rename two bins')).toBeInTheDocument();
    expect(screen.queryByText('Stopped.')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Review again' }));
    expect(onReview).toHaveBeenCalledTimes(1);

    const loading = { pending: null, messages: [], calls: [], state: 'loading' as const };
    rerender(
      <AskAiAnswer
        {...props}
        last={false}
        exchange={{ ...stopped, request: { ...loading, review: true } }}
        onReview={onReview}
      />
    );
    expect(screen.queryByText('Rename two bins')).not.toBeInTheDocument();
    rerender(<AskAiAnswer {...props} last={false} exchange={{ ...stopped, passed: null }} />);
    expect(screen.queryByText('Stopped.')).not.toBeInTheDocument();
    rerender(<AskAiAnswer {...props} exchange={exchange({ text: '', status: 'stopped' })} />);
    expect(screen.getByText('Stopped.')).toBeInTheDocument();
  });

  it('names the one call that the browser prepares, and no single one of several', () => {
    const loading = { pending: {}, messages: [], calls: [], state: 'loading' as const };
    const step = (id: string, key: string) => ({
      id,
      kind: 'yours' as const,
      state: 'waiting' as const,
      label: key,
      key,
    });
    const asking = (steps: Exchange['steps']) =>
      exchange({ text: '', status: 'asking', request: loading, steps });
    const { rerender } = render(
      <AskAiAnswer {...props} exchange={asking([step('p', 'readPhotoOutlines')])} />
    );
    expect(screen.getByText('Tracing the tools in your photo')).toBeInTheDocument();
    expect(screen.queryByText('Reading your data in this browser…')).not.toBeInTheDocument();

    rerender(
      <AskAiAnswer
        {...props}
        exchange={asking([step('p', 'readPhotoOutlines'), step('c', 'readCutouts')])}
      />
    );
    expect(screen.getByText('Reading your data in this browser…')).toBeInTheDocument();
    expect(screen.queryByText('Tracing the tools in your photo')).not.toBeInTheDocument();
  });

  it('keeps the explanation of a /check above the card of its fix and the answer after it', () => {
    const open = vi.spyOn(window, 'open').mockReturnValue(null);
    const fix = {
      id: 'c',
      title: 'Move the spare bin',
      kind: 'change' as const,
      preview: null,
      data: {},
      unavailable: false,
    };
    const request = {
      pending: {},
      messages: [],
      calls: [fix],
      state: 'asking' as const,
    };
    const lead = 'Two bins overlap. See [the grid](/docs/layouts/placing-bins).';
    const { rerender } = render(
      <AskAiAnswer {...props} exchange={exchange({ lead, text: '', status: 'asking', request })} />
    );
    const apply = screen.getByRole('button', { name: 'Apply' });
    expect(screen.getByText(/Two bins overlap/).compareDocumentPosition(apply)).toBe(
      Node.DOCUMENT_POSITION_FOLLOWING
    );
    fireEvent.click(screen.getByRole('link', { name: 'the grid' }));
    expect(open).toHaveBeenCalledWith('/docs/layouts/placing-bins', '_blank', 'noopener');
    open.mockRestore();

    rerender(<AskAiAnswer {...props} exchange={exchange({ lead, text: 'Moved it.' })} />);
    expect(
      screen.getByText(/Two bins overlap/).compareDocumentPosition(screen.getByText('Moved it.'))
    ).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
  });

  it('copies an explanation that is the whole answer', async () => {
    const writeText = vi.fn(() => Promise.resolve());
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } });
    render(<AskAiAnswer {...props} exchange={exchange({ lead: 'Two bins overlap.', text: '' })} />);
    fireEvent.click(screen.getByRole('button', { name: 'Copy' }));
    await waitFor(() => expect(writeText).toHaveBeenCalledWith('Two bins overlap.'));
    Reflect.deleteProperty(navigator, 'clipboard');
  });

  it('offers no Retry and no thumbs on an answer that the app gave itself', () => {
    render(
      <AskAiAnswer {...props} exchange={exchange({ local: true, traceId: null, steps: [] })} />
    );
    expect(screen.getByRole('button', { name: 'Copy' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Retry' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Good answer' })).not.toBeInTheDocument();
  });

  it('turns a label with a target into a button that shows it', () => {
    const onShowMe = vi.fn();
    render(
      <AskAiAnswer
        {...props}
        exchange={exchange()}
        onShowMe={onShowMe}
        showMe={{ showMe: (label) => label === 'Half-grid mode', title: 'Show' }}
      />
    );
    fireEvent.click(screen.getByRole('button', { name: 'Half-grid mode' }));
    expect(onShowMe).toHaveBeenCalledWith('Half-grid mode');
  });

  it('keeps a label plain without a target, and opens docs links beside the app', () => {
    const open = vi.spyOn(window, 'open').mockReturnValue(null);
    render(<AskAiAnswer {...props} exchange={exchange()} />);
    expect(screen.queryByRole('button', { name: 'Half-grid mode' })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('link', { name: 'read more' }));
    expect(open).toHaveBeenCalledWith('/docs/layouts/half-grid', '_blank', 'noopener');
    open.mockRestore();
  });

  it('says what it did in one line, and opens the steps in the reader language', () => {
    render(<AskAiAnswer {...props} exchange={exchange()} />);
    const line = screen.getByRole('button', { name: 'Read the docs' });
    expect(line).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByText('Reading Layouts › Half grid')).not.toBeInTheDocument();
    fireEvent.click(line);
    expect(screen.getByText('Reading Layouts › Half grid')).toBeInTheDocument();
  });

  it('shows the row of a stored change set in a tab that has no decision for it', () => {
    useAskAiDecisions.setState({ decisions: {} });
    const steps = [
      { id: 'a', kind: 'change' as const, state: 'done' as const, label: 'Spice drawer' },
      { id: 'b', kind: 'change' as const, state: 'done' as const, label: 'Deeper floor' },
      { id: 'c', kind: 'change' as const, state: 'done' as const, label: 'Refused set' },
    ];
    const decided = [
      { ...steps[0], decided: 'applied' as const },
      { ...steps[1], decided: 'declined' as const },
      steps[2],
    ];
    render(<AskAiAnswer {...props} exchange={exchange({ steps: decided, applied: true })} />);
    expect(screen.getByRole('region', { name: 'Applied' })).toHaveTextContent('Spice drawer');
    expect(screen.getByRole('region', { name: 'Not applied' })).toHaveTextContent('Deeper floor');
    expect(screen.getAllByRole('region')).toHaveLength(2);
    expect(screen.queryByRole('button', { name: 'Undo' })).not.toBeInTheDocument();
  });

  it('leaves an Applied row with Undo while the set is the top undo step', () => {
    const history = useHistoryStore.getState();
    history.clear();
    history.push(createTestLayout(), 'layout.applyChangeSet');
    useAskAiDecisions
      .getState()
      .record(
        'c',
        { outcome: 'applied', summary: 'Spice drawer' },
        useHistoryStore.getState().past.at(-1)
      );
    const change = {
      id: 'c',
      kind: 'change' as const,
      state: 'done' as const,
      label: 'Spice drawer',
    };
    render(<AskAiAnswer {...props} exchange={exchange({ steps: [change], applied: true })} />);
    expect(screen.getByRole('region', { name: 'Applied' })).toHaveTextContent('Spice drawer');
    expect(screen.getByRole('button', { name: 'Undo' })).toBeInTheDocument();
  });

  it('shows the Applied row and its Undo in place of the card while the result of Apply waits', () => {
    const history = useHistoryStore.getState();
    history.clear();
    history.push(createTestLayout(), 'layout.applyChangeSet');
    useAskAiDecisions.setState({ decisions: {} });
    const call = {
      id: 'c',
      kind: 'change' as const,
      title: 'Spice drawer',
      preview: null,
      data: {},
      unavailable: false,
    };
    const sending = { pending: {}, messages: [], calls: [call], state: 'sending' as const };
    const change = {
      id: 'c',
      kind: 'change' as const,
      state: 'waiting' as const,
      label: 'Spice drawer',
    };
    const waiting = exchange({ text: '', status: 'asking', request: sending, steps: [change] });
    const { rerender } = render(<AskAiAnswer {...props} exchange={waiting} />);
    expect(screen.getByRole('button', { name: 'Apply' })).toBeDisabled();
    expect(screen.queryByRole('region', { name: 'Applied' })).not.toBeInTheDocument();

    useAskAiDecisions
      .getState()
      .record(
        'c',
        { outcome: 'applied', summary: 'Spice drawer' },
        useHistoryStore.getState().past.at(-1)
      );
    rerender(<AskAiAnswer {...props} exchange={{ ...waiting }} />);
    expect(screen.queryByRole('button', { name: 'Apply' })).not.toBeInTheDocument();
    expect(screen.getByRole('region', { name: 'Applied' })).toHaveTextContent('Spice drawer');
    expect(screen.getByRole('button', { name: 'Undo' })).toBeInTheDocument();
  });

  it('tags the question with its tool once the chat spans tools', () => {
    const { rerender } = render(
      <AskAiAnswer {...props} exchange={exchange({ page: 'app/designer' })} />
    );
    expect(screen.queryByText('in Bins')).not.toBeInTheDocument();
    rerender(<AskAiAnswer {...props} exchange={exchange({ page: 'app/designer' })} showMode />);
    expect(screen.getByText('in Bins')).toBeInTheDocument();
  });

  it('words a failure from its code', () => {
    render(
      <AskAiAnswer {...props} exchange={exchange({ text: '', status: 'error', notice: 'busy' })} />
    );
    expect(screen.getByText('Ask AI is busy. Try again in a minute.')).toBeInTheDocument();
  });

  it('puts Retry in the notice that asks for it, one time', () => {
    const onRetry = vi.fn();
    render(
      <AskAiAnswer
        {...props}
        onRetry={onRetry}
        exchange={exchange({ text: '', status: 'error', notice: 'failed' })}
      />
    );
    const notice = screen.getByText(/Ask AI did not answer/).closest('[data-notice]');
    expect(notice).toHaveAttribute('data-notice', 'failed');
    const retry = within(notice as HTMLElement).getByRole('button', { name: 'Retry' });
    expect(retry).toHaveTextContent('Retry');
    expect(screen.getAllByRole('button', { name: 'Retry' })).toHaveLength(1);
    fireEvent.click(retry);
    expect(onRetry).toHaveBeenCalledOnce();
  });

  it('keeps Retry out of a notice that it cannot help', () => {
    render(
      <AskAiAnswer
        {...props}
        exchange={exchange({ text: '', status: 'error', notice: 'tooLong' })}
      />
    );
    const notice = screen.getByText(/This chat is too long/).closest('[data-notice]');
    expect(within(notice as HTMLElement).queryByRole('button')).toBeNull();
  });

  it.each([
    { notice: 'unavailable', text: 'Ask AI is not available now. Try again later.', buttons: [] },
    { notice: 'serverFailed', text: 'Ask AI did not answer. Press Retry.', buttons: ['Retry'] },
  ] as const)('words $notice with no connection and the buttons $buttons', (expected) => {
    const { notice, text, buttons } = expected;
    render(<AskAiAnswer {...props} exchange={exchange({ text: '', status: 'error', notice })} />);
    const shown = screen.getByText(text).closest('[data-notice]') as HTMLElement;
    const names = within(shown).queryAllByRole('button');
    expect(names.map((button) => button.textContent)).toEqual(buttons);
    expect(screen.queryByText(/online/)).toBeNull();
  });

  it('tells a maker who used the day so, and offers Retry only when the panel gives it', () => {
    const limited = exchange({ text: '', status: 'error', notice: 'dailyLimit' });
    const { rerender } = render(<AskAiAnswer {...props} exchange={limited} onRetry={undefined} />);
    expect(screen.getByText('You reached your limit of questions for today.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Retry' })).toBeNull();
    // The next day, the same question can go again.
    rerender(<AskAiAnswer {...props} exchange={limited} />);
    expect(screen.getByRole('button', { name: 'Retry' })).toBeInTheDocument();
  });

  it('shows Retry on a good answer as an icon with its name', () => {
    render(<AskAiAnswer {...props} exchange={exchange({ status: 'done' })} />);
    const retry = screen.getByRole('button', { name: 'Retry' });
    expect(retry).toHaveAttribute('title', 'Retry');
    expect(retry).not.toHaveTextContent('Retry');
  });

  it('keeps a 44 px target under a finger for each dense action', () => {
    const coarse = ['pointer-coarse:min-h-[44px]', 'pointer-coarse:min-w-[44px]'];
    const { unmount } = render(
      <AskAiAnswer {...props} exchange={exchange({ status: 'done', traceId: 't1' })} />
    );
    for (const name of ['Copy', 'Retry', 'Good answer', 'Bad answer']) {
      expect(screen.getByRole('button', { name })).toHaveClass(...coarse);
    }
    unmount();
    render(
      <AskAiAnswer
        {...props}
        exchange={exchange({ text: '', status: 'error', notice: 'failed' })}
      />
    );
    expect(screen.getByRole('button', { name: 'Retry' })).toHaveClass(...coarse);
  });

  it('wraps the header cells of a table as it wraps the body cells, so a long name fits the dock', () => {
    const table = '| Setting | Value |\n| --- | --- |\n| Height | 3u |';
    const { container } = render(
      <AskAiAnswer {...props} exchange={exchange({ text: table, status: 'done' })} />
    );
    const body = container.querySelector('table')?.parentElement;
    expect(body?.className).toContain('[&_th]:[overflow-wrap:anywhere]');
    expect(body?.className).toContain('[&_td]:[overflow-wrap:anywhere]');
  });

  it('asks why after a thumbs down, sends the reason on the same answer, and stops after a thumbs up', async () => {
    const onFeedback = vi.fn(() => Promise.resolve(true));
    const rated = (feedback: 1 | -1 | null) => (
      <AskAiAnswer
        {...props}
        onFeedback={onFeedback}
        exchange={exchange({ status: 'done', traceId: 't1', feedback })}
      />
    );
    const { rerender } = render(rated(null));
    expect(screen.queryByRole('heading', { name: 'What was wrong?' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Bad answer' }));
    expect(onFeedback).toHaveBeenLastCalledWith(-1);
    rerender(rated(-1));
    expect(screen.getByRole('heading', { name: 'What was wrong?' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Too long' }));
    fireEvent.click(screen.getByRole('button', { name: 'Send feedback' }));
    expect(onFeedback).toHaveBeenLastCalledWith(-1, { reason: 'too_long' });
    expect(await screen.findByRole('status')).toHaveTextContent('Thanks.');
    fireEvent.click(screen.getByRole('button', { name: 'Good answer' }));
    expect(onFeedback).toHaveBeenLastCalledWith(1);
    rerender(rated(1));
    expect(screen.queryByRole('status')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Bad answer' }));
    rerender(rated(-1));
    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    expect(screen.queryByRole('heading', { name: 'What was wrong?' })).toBeNull();
    // The card took the focus with it, so it goes back to the button that opened the card.
    expect(screen.getByRole('button', { name: 'Bad answer' })).toHaveFocus();
  });

  it('asks nothing about an answer that has no thumbs down, such as one asked again', () => {
    const rated = (feedback: 1 | -1 | null) => (
      <AskAiAnswer {...props} exchange={exchange({ status: 'done', traceId: 't1', feedback })} />
    );
    const { rerender } = render(rated(null));
    fireEvent.click(screen.getByRole('button', { name: 'Bad answer' }));
    rerender(rated(-1));
    expect(screen.getByRole('heading', { name: 'What was wrong?' })).toBeInTheDocument();
    rerender(rated(null));
    expect(screen.queryByRole('heading', { name: 'What was wrong?' })).toBeNull();
  });

  it('shows no thumbs when a thumb would reach nobody', () => {
    render(
      <AskAiAnswer
        {...props}
        canRate={false}
        exchange={exchange({ status: 'done', traceId: 't1' })}
      />
    );
    expect(screen.getByRole('button', { name: 'Copy' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Good answer' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Bad answer' })).toBeNull();
  });

  it('keeps the thumbs down on an answer that credits paid for, without a question that would reach nobody', () => {
    const rated = (more: Partial<Exchange>) => (
      <AskAiAnswer
        {...props}
        canRate={false}
        exchange={exchange({ status: 'done', traceId: 't1', paid: 2, ...more })}
      />
    );
    const { rerender } = render(rated({}));
    expect(screen.queryByRole('button', { name: 'Good answer' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Bad answer' }));
    rerender(rated({ feedback: -1, creditsBack: 2 }));
    expect(screen.getByRole('status')).toHaveTextContent('You got 2 credits back.');
    expect(screen.queryByRole('heading', { name: 'What was wrong?' })).toBeNull();
  });

  it('offers no Retry once applied changes can get no answer', () => {
    render(
      <AskAiAnswer
        {...props}
        exchange={exchange({ status: 'error', applied: true, notice: 'appliedNoAnswer' })}
      />
    );
    expect(
      screen.getByText(/Ask AI applied the changes, but its answer did not arrive/)
    ).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Retry' })).not.toBeInTheDocument();
  });

  it('offers Retry after applied changes only to get the answer that failed', () => {
    const { rerender } = render(
      <AskAiAnswer {...props} exchange={exchange({ status: 'done', applied: true })} />
    );
    expect(screen.queryByRole('button', { name: 'Retry' })).not.toBeInTheDocument();
    rerender(
      <AskAiAnswer
        {...props}
        exchange={exchange({ status: 'error', applied: true, notice: 'appliedRetry' })}
      />
    );
    expect(screen.getByRole('button', { name: 'Retry' })).toBeInTheDocument();
  });

  it('says when more comes after the allowance ran out in the middle, and keeps the way to go on', () => {
    const moreAt = new Date(2027, 0, 10, 15, 5).getTime();
    const stopped = exchange({ status: 'error', applied: true, notice: 'allowanceUsed', moreAt });
    const { rerender } = render(<AskAiAnswer {...props} exchange={stopped} />);
    const notice = screen.getByText(/Ask AI stopped here/);
    expect(notice.textContent.replace(/\s+/gu, ' ')).toBe(
      'You have used all of your AI for now, so Ask AI stopped here. Its work so far stays. More comes at 3:05 PM.'
    );
    expect(screen.getByRole('button', { name: 'Retry' })).toBeInTheDocument();
    rerender(<AskAiAnswer {...props} exchange={{ ...stopped, moreAt: undefined }} />);
    expect(screen.getByText(/Its work so far stays\.$/)).toBeInTheDocument();
  });

  it('says that the allowance is used up when no more comes, and that Retry asks again', () => {
    const over = exchange({ status: 'error', notice: 'allowanceOver' });
    const support = { label: 'Become a Supporter', open: vi.fn() };
    render(<AskAiAnswer {...props} exchange={over} support={support} />);
    expect(screen.getByText(/Ask AI stopped here/).textContent.replace(/\s+/gu, ' ')).toBe(
      'You have used all of your AI, so Ask AI stopped here. Press Retry to ask this question again.'
    );
    expect(screen.getByRole('button', { name: 'Retry' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: support.label })).toBeInTheDocument();
  });

  it('names no change after a report whose answer failed', () => {
    const failed = exchange({ status: 'error', applied: true, reported: true, text: '' });
    const { rerender } = render(
      <AskAiAnswer {...props} exchange={{ ...failed, notice: 'appliedRetry' }} />
    );
    expect(screen.queryByText(/applied the changes/)).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Retry' })).toBeInTheDocument();
    rerender(<AskAiAnswer {...props} exchange={{ ...failed, notice: 'appliedNoAnswer' }} />);
    expect(screen.queryByText(/applied the changes/)).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Retry' })).not.toBeInTheDocument();
    rerender(
      <AskAiAnswer
        {...props}
        exchange={{ ...failed, appliedHere: true, notice: 'appliedNoAnswer' }}
      />
    );
    expect(screen.getByText(/applied the changes/)).toBeInTheDocument();
  });

  it('shows one row for a reviewed report that failed, the one that can bring it back', () => {
    const call = { id: 'toolu_rep', name: 'send_report', input: {} };
    useAskAiDecisions
      .getState()
      .record(call.id, { outcome: 'declined', summary: 'It froze.', tool: 'report' });
    const step = { id: call.id, kind: 'change', state: 'done', label: 'Report', key: 'x' } as const;
    const passed = {
      call,
      title: 'Tell the developers',
      data: null,
      problem: 'It did not arrive.',
    };
    const answered = exchange({ steps: [step], passed });
    const { rerender } = render(<AskAiAnswer {...props} exchange={answered} onReview={vi.fn()} />);
    expect(screen.getAllByRole('region', { name: 'Not sent' })).toHaveLength(1);
    expect(screen.getByRole('button', { name: 'Review again' })).toBeInTheDocument();
    rerender(
      <AskAiAnswer {...props} exchange={{ ...answered, passed: null }} onReview={vi.fn()} />
    );
    expect(screen.getByRole('region', { name: 'Not sent' })).toHaveTextContent('It froze.');
  });

  it('offers the replies of the newest finished answer, and sends the one tapped', () => {
    const onReply = vi.fn();
    const asked = exchange({
      text: 'Which pens?\n\n[[reply:Pencils, laid flat]]\n[[reply:Markers, standing up]]',
    });
    const { rerender } = render(<AskAiAnswer {...props} exchange={asked} onReply={onReply} />);
    const group = screen.getByRole('group', { name: 'Answers to “Which pens?”' });
    expect(group).toHaveTextContent('Pencils, laid flat');
    expect(screen.getByText('Or type your own answer.')).toBeInTheDocument();
    expect(screen.queryByText(/\[\[reply/)).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Markers, standing up' }));
    expect(onReply).toHaveBeenCalledWith('Markers, standing up');

    rerender(<AskAiAnswer {...props} last={false} exchange={asked} onReply={onReply} />);
    expect(screen.queryByRole('group', { name: /Answers to/ })).not.toBeInTheDocument();
    for (const status of ['streaming', 'stopped', 'error', 'asking'] as const) {
      rerender(<AskAiAnswer {...props} exchange={{ ...asked, status }} onReply={onReply} />);
      expect(screen.queryByRole('button', { name: 'Pencils, laid flat' })).not.toBeInTheDocument();
    }
  });
});
