import { describe, expect, it } from 'vitest';
import { stepUndone } from '@/features/ask-ai/utils/stepUndone';

describe('stepUndone', () => {
  const history = { past: [{ step: 1 }, {}], future: [{ step: 2 }] };

  it.each([
    [1, false],
    [2, true],
    [3, null],
    [undefined, null],
  ])('reads step %s as %s', (step, undone) => {
    expect(stepUndone(step, history)).toBe(undone);
  });
});
