import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import { AskAiCreditsBack } from './AskAiCreditsBack';

describe('AskAiCreditsBack', () => {
  it.each([
    [2, 'You got 2 credits back.'],
    [1, 'You got 1 credit back.'],
    [0, 'This answer still uses its credits. You got credits back 3 times this month.'],
  ])('says what came back: %i', (credits, text) => {
    render(<AskAiCreditsBack credits={credits} />);
    expect(screen.getByRole('status')).toHaveTextContent(text);
  });
});
