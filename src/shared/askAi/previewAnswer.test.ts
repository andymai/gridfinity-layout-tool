import { beforeEach, describe, expect, it } from 'vitest';
import { offerPreviewAnswer, usePreviewAnswer } from './previewAnswer';

const answer = (applyLabel: string) => ({
  applyLabel,
  apply: null,
  discard: null,
  focusChat: null,
});

describe('offerPreviewAnswer', () => {
  beforeEach(() => usePreviewAnswer.setState({ answer: null }));

  it('offers the answers of a card until the card ends', () => {
    const end = offerPreviewAnswer(answer('Apply'));
    expect(usePreviewAnswer.getState().answer?.applyLabel).toBe('Apply');
    end();
    expect(usePreviewAnswer.getState().answer).toBeNull();
  });

  it('leaves the answers of a newer card alone', () => {
    const end = offerPreviewAnswer(answer('Apply'));
    offerPreviewAnswer(answer('Make a new design'));
    end();
    expect(usePreviewAnswer.getState().answer?.applyLabel).toBe('Make a new design');
  });
});
