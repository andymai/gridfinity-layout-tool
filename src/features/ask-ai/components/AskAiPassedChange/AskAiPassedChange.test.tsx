import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';
import type { PassedChange } from '@/agent/client/session';
import { useLayoutStore } from '@/core/store';
import { layoutId } from '@/core/types';
import { createTestLayout, resetAllStores } from '@/test/testUtils';
import { registerDesignOnScreen } from '../../adapter';
import { PREPARE_FAILED, PREPARE_FAILED_GENERAL } from '@/agent/contract/prepareFailure';
import { AskAiPassedChange } from './AskAiPassedChange';

const change = (extra: Partial<PassedChange> = {}): PassedChange => ({
  call: { id: 'toolu_a', name: 'propose_changes', input: {} },
  title: 'Add three bins',
  data: { input: {}, layoutId: 'desk' },
  ...extra,
});
const onReview = vi.fn();
const button = () => screen.getByRole('button', { name: 'Review again' });

beforeEach(() => {
  resetAllStores();
  onReview.mockClear();
  useLayoutStore.setState({ activeLayoutId: layoutId('desk'), layout: createTestLayout() });
});

describe('AskAiPassedChange', () => {
  it('names the change, and reviews it again', () => {
    render(<AskAiPassedChange change={change()} toolMode="layout" onReview={onReview} />);
    expect(screen.getByText('Not applied')).toBeInTheDocument();
    expect(screen.getByText('Add three bins')).toBeInTheDocument();
    fireEvent.click(button());
    expect(onReview).toHaveBeenCalledTimes(1);
  });

  it('says that a passed report was not sent, and reviews it from any tool', () => {
    const report = change({
      call: { id: 'toolu_r', name: 'send_report', input: {} },
      title: 'Tell the developers about a problem',
      data: { tool: 'report', kind: 'problem', text: 'It froze.' },
    });
    render(<AskAiPassedChange change={report} toolMode="designer" onReview={onReview} />);
    expect(screen.getByText('Not sent')).toBeInTheDocument();
    expect(button()).toBeEnabled();
  });

  it('waits for its own layout, and follows the layout that opens', () => {
    useLayoutStore.setState({ activeLayoutId: layoutId('shed') });
    render(<AskAiPassedChange change={change()} toolMode="layout" onReview={onReview} />);
    expect(button()).toBeDisabled();
    expect(screen.getByText('To review it, open its layout.')).toBeInTheDocument();
    act(() => useLayoutStore.setState({ activeLayoutId: layoutId('desk') }));
    expect(button()).toBeEnabled();
  });

  it('waits for its own design in the bin designer', () => {
    registerDesignOnScreen({
      subscribe: () => () => undefined,
      shows: () => false,
      inSession: () => false,
    });
    const data = { tool: 'design', target: 'open', designId: 'tray', session: 1 };
    render(<AskAiPassedChange change={change({ data })} toolMode="designer" onReview={onReview} />);
    expect(button()).toBeDisabled();
    expect(screen.getByText('To review it, open its design in Bins.')).toBeInTheDocument();
  });

  it('says why the last review could not apply it', () => {
    const { rerender } = render(
      <AskAiPassedChange
        change={change({ problem: 'Two bins overlap.' })}
        toolMode="layout"
        onReview={onReview}
      />
    );
    expect(screen.getByText('It no longer fits: Two bins overlap.')).toBeInTheDocument();
    rerender(
      <AskAiPassedChange change={change({ problem: null })} toolMode="layout" onReview={onReview} />
    );
    expect(screen.getByText('The app could not apply this change. Try again.')).toBeInTheDocument();
  });

  it.each([
    ['a design change', PREPARE_FAILED],
    ['another change', PREPARE_FAILED_GENERAL],
  ])(
    'keeps the text for the model out of the row of %s that failed to prepare',
    (_what, problem) => {
      render(
        <AskAiPassedChange change={change({ problem })} toolMode="layout" onReview={onReview} />
      );
      expect(
        screen.getByText('The app could not apply this change. Try again.')
      ).toBeInTheDocument();
      expect(screen.queryByText(/It no longer fits/)).toBeNull();
    }
  );

  it.each([
    ['its card did not come back', null],
    ['the app had an error', PREPARE_FAILED_GENERAL],
  ])('says that a report could not be prepared when %s', (_why, problem) => {
    const report = change({
      call: { id: 'toolu_r', name: 'send_report', input: {} },
      title: 'Tell the developers about a problem',
      data: { tool: 'report', kind: 'problem', text: 'It froze.' },
      problem,
    });
    render(<AskAiPassedChange change={report} toolMode="layout" onReview={onReview} />);
    expect(
      screen.getByText('The app could not prepare this report. Try again.')
    ).toBeInTheDocument();
    expect(screen.queryByText(/could not apply/)).toBeNull();
  });

  it('points to the library, with no way back, after a part of it was saved', () => {
    render(
      <AskAiPassedChange
        change={change({ problem: 'The device is full.', partly: true })}
        toolMode="layout"
        onReview={onReview}
      />
    );
    expect(screen.getByText('Partly applied')).toBeInTheDocument();
    expect(screen.getByText(/saved designs are in your library/)).toBeInTheDocument();
    expect(screen.queryByText('Not applied')).toBeNull();
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('gives a finger a target of 44 px', () => {
    render(<AskAiPassedChange change={change()} toolMode="layout" onReview={onReview} touch />);
    expect(button()).toHaveClass('min-h-[44px]', 'pointer-coarse:min-h-[44px]');
  });

  it('is off while an answer runs or another card waits', () => {
    render(<AskAiPassedChange change={change()} toolMode="layout" onReview={onReview} disabled />);
    expect(button()).toBeDisabled();
  });
});
