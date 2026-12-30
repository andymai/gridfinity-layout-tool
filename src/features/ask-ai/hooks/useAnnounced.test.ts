import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { renderHook } from '@testing-library/react';
import { useInteractionStore } from '@/core/store/interaction';
import { useAnnounced } from './useAnnounced';

describe('useAnnounced', () => {
  const say = vi.fn();
  const before = useInteractionStore.getState().announceToScreenReader;
  beforeEach(() => {
    say.mockClear();
    useInteractionStore.setState({ announceToScreenReader: say });
  });
  afterEach(() => useInteractionStore.setState({ announceToScreenReader: before }));

  const show = (line = '') =>
    renderHook(({ step, line: now, working }) => useAnnounced(step, now, working), {
      initialProps: { step: '', line, working: false },
    });

  it('says each step once, and nothing for the line that the panel opens with', () => {
    const { rerender } = show('3 left.');
    expect(say).not.toHaveBeenCalled();
    rerender({ step: 'Answering.', line: '3 left.', working: true });
    rerender({ step: 'Answering.', line: '3 left.', working: true });
    expect(say.mock.calls).toEqual([['Answering.']]);
  });

  it('says a new line with the end of the answer, in one message', () => {
    const { rerender } = show('1 left.');
    rerender({ step: 'Answering.', line: '1 left.', working: true });
    rerender({ step: 'Answering.', line: 'Used up.', working: true });
    rerender({ step: 'Answered.', line: 'Used up.', working: false });
    expect(say.mock.calls).toEqual([['Answering.'], ['Answered. Used up.']]);
  });

  it('says a line that changes later, such as after the reader picked another level', () => {
    const { rerender } = show('Uses 1 credit.');
    rerender({ step: '', line: 'Quick answers.', working: false });
    rerender({ step: '', line: '', working: false });
    expect(say.mock.calls).toEqual([['Quick answers.']]);
  });
});
