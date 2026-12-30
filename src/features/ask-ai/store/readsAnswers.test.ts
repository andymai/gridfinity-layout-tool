import { beforeEach, describe, expect, it } from 'vitest';
import { useReadsAnswers } from './readsAnswers';

describe('useReadsAnswers', () => {
  beforeEach(() => useReadsAnswers.setState({ answers: {} }));

  it('keeps one answer for each change', () => {
    const { answer } = useReadsAnswers.getState();
    answer('toolu_a', true);
    answer('toolu_b', true);
    answer('toolu_b', false);
    expect(useReadsAnswers.getState().answers).toEqual({ toolu_a: true, toolu_b: false });
  });
});
