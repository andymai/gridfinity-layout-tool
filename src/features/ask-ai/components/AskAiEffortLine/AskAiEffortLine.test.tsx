import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { hasEffortLine } from '../../hooks/useEffort';
import type { EffortNow } from '../../hooks/useEffort';
import { AskAiEffortLine } from './AskAiEffortLine';

const free: EffortNow = {
  on: 'quick',
  wanted: 'quick',
  price: 0,
  usedUp: { quick: false, standard: false, deep: true },
  standardFree: true,
  standardADay: 15,
  credits: null,
};
const credits = (left: number, open = true) => ({ onSale: true, left, open });
const usedUp = { ...free.usedUp, standard: true };
const onGetCredits = vi.fn();
const line = (effort: Partial<EffortNow>) => {
  const { container } = render(
    <AskAiEffortLine {...free} {...effort} id="line" onGetCredits={onGetCredits} />
  );
  return container.querySelector('#line');
};

describe('AskAiEffortLine', () => {
  it('shows only for a question with a price, for the free one on Deep, and for one on another level than its chat', () => {
    expect(hasEffortLine(free)).toBe(false);
    expect(hasEffortLine({ ...free, price: 1 })).toBe(true);
    expect(hasEffortLine({ ...free, usedUp })).toBe(true);
    expect(hasEffortLine({ ...free, wanted: 'deep' })).toBe(true);
    expect(hasEffortLine({ ...free, on: 'deep', wanted: 'deep', price: 0 })).toBe(true);
  });

  it.each([
    [
      'the price',
      { on: 'standard', price: 1, credits: credits(3) },
      'This question uses 1 credit. You have 3 left.',
    ],
    [
      'the price of Deep',
      { on: 'deep', wanted: 'deep', price: 2, credits: credits(3) },
      'This question uses 2 credits. You have 3 left.',
    ],
    [
      'that Deep is free now, and not that Standard is used up',
      {
        on: 'deep',
        wanted: 'deep',
        usedUp: { ...usedUp, deep: false },
        credits: { ...credits(0), trial: 'now' },
      },
      'This question on Deep is free.',
    ],
    [
      'that only Quick answers, without a sale',
      { usedUp },
      'Standard is used up for today. Quick still answers.',
    ],
    [
      'the same with the way to credits',
      { usedUp, credits: credits(0) },
      'Standard is used up for today. Quick still answers. Get credits',
    ],
    [
      'that Deep needs more credits',
      { on: 'standard', wanted: 'deep', credits: credits(1) },
      'Deep needs 2 credits, and you have 1. Get credits',
    ],
    [
      'that Deep rests for all, with nothing to buy',
      { on: 'standard', wanted: 'deep', credits: credits(9, false) },
      'Deep is used up for today.',
    ],
  ] as const)('says %s', (_name, effort, text) => {
    expect(line(effort)?.textContent?.trim()).toBe(text);
  });

  it('opens the offer', () => {
    line({ usedUp, credits: credits(0) });
    fireEvent.click(screen.getByRole('button', { name: 'Get credits' }));
    expect(onGetCredits).toHaveBeenCalledOnce();
  });
});
