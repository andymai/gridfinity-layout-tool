import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { NO_ALLOWANCE } from '../../hooks/useAllowance';
import type { AllowanceNow } from '../../hooks/useAllowance';
import { hasEffortLine } from '../../hooks/useEffort';
import type { EffortNow } from '../../hooks/useEffort';
import { AskAiEffortLine } from './AskAiEffortLine';

const BACK = new Date(2026, 11, 30, 16, 0).getTime();
const free: EffortNow = {
  on: 'quick',
  wanted: 'quick',
  price: 0,
  usedUp: { quick: false, standard: false, deep: true },
  standardFree: true,
  standardRest: null,
  quickForFree: false,
  standardADay: 15,
  quickADay: 50,
  left: null,
  credits: null,
  allowance: NO_ALLOWANCE,
};
const supporter = (left: number, moreAt: number | null = BACK - 3_600_000): AllowanceNow => ({
  givesDeep: true,
  until: BACK,
  low: { left, moreAt },
  standard: left > 0,
  deep: left > 2,
  timeHelps: left <= 2,
});
const credits = (left: number, open = true) => ({ onSale: true, left, open });
const usedUp = { ...free.usedUp, standard: true };
const out = {
  usedUp,
  standardFree: false,
  standardRest: { own: true, limit: 15, backAt: BACK },
} as const;
const left = (standard: number, quick: number) => ({ standard, quick, until: BACK });
const onGetCredits = vi.fn();
const onUseQuick = vi.fn();
const support = { label: 'Become a Supporter', open: vi.fn() };
const line = (effort: Partial<EffortNow>, way: typeof support | null = null) => {
  const { container } = render(
    <AskAiEffortLine
      {...free}
      {...effort}
      id="line"
      onGetCredits={onGetCredits}
      onUseQuick={onUseQuick}
      support={way}
    />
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
      out,
      'You used your 15 free questions on Medium. They are back at 4:00 PM. Quick still answers.',
    ],
    [
      'that the budget of all readers is used up, and not the questions of this one',
      { ...out, standardRest: { own: false, limit: null, backAt: BACK } },
      'The free questions on Medium are used up for everyone. They are back at 4:00 PM. Quick still answers.',
    ],
    [
      'the last free questions on Standard',
      { on: 'standard', wanted: 'standard', left: left(3, 50) },
      '3 free questions left on Medium today.',
    ],
    [
      'the last one, with no offer of credits',
      { on: 'standard', wanted: 'standard', left: left(1, 50), credits: credits(0) },
      '1 free question left on Medium today.',
    ],
    [
      'the last free questions on Quick',
      { left: left(9, 2) },
      '2 free questions left on Quick today.',
    ],
    [
      'the last ones on Quick after Standard is used up',
      { ...out, left: left(0, 1) },
      'You used your 15 free questions on Medium. They are back at 4:00 PM. 1 free question left on Quick today.',
    ],
    [
      'the price, with the way to a free answer',
      {
        ...out,
        on: 'standard',
        wanted: 'standard',
        price: 1,
        usedUp: free.usedUp,
        credits: credits(3),
      },
      'This question uses 1 credit. You have 3 left. Use Quick for free',
    ],
    [
      'that both levels are used up before it uses credits',
      {
        ...out,
        on: 'standard',
        wanted: 'standard',
        price: 1,
        usedUp: { ...free.usedUp, quick: true },
        credits: credits(3),
      },
      'The free questions on Quick and Medium are used up. They are back at 4:00 PM. This question uses 1 credit. You have 3 left.',
    ],
    [
      'that both levels are used up while the last answer runs',
      { ...out, usedUp: { ...usedUp, quick: true }, left: left(0, 0) },
      'The free questions on Quick and Medium are used up. They are back at 4:00 PM.',
    ],
    [
      'why Standard answers a chat on Quick',
      { on: 'standard', usedUp: { ...free.usedUp, quick: true }, left: left(9, 0) },
      'The free questions on Quick are used up. They are back at 4:00 PM. Medium still answers.',
    ],
    [
      'the same with the last ones on Standard',
      { on: 'standard', usedUp: { ...free.usedUp, quick: true }, left: left(2, 0) },
      'The free questions on Quick are used up. They are back at 4:00 PM. 2 free questions left on Medium today.',
    ],
    [
      'two ways on, apart from each other',
      {
        ...out,
        on: 'standard',
        wanted: 'deep',
        price: 1,
        usedUp: free.usedUp,
        credits: credits(1),
      },
      'Deep needs 2 credits, and you have 1. This question uses 1 credit. You have 1 left. Use Quick for free · Get credits',
    ],
    [
      'why Quick answers after the reader took that way, with no offer of credits',
      { ...out, usedUp: free.usedUp, quickForFree: true, credits: credits(3) },
      'You used your 15 free questions on Medium. They are back at 4:00 PM. Quick still answers.',
    ],
    [
      'the same with the way to credits',
      { ...out, credits: credits(0) },
      'You used your 15 free questions on Medium. They are back at 4:00 PM. Quick still answers. Get credits',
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
    [
      'that little is left for a Supporter, and when more comes',
      { on: 'standard', allowance: supporter(5) },
      'You have used a lot of AI. About 5 more questions for now. More comes at 3:00 PM.',
    ],
    [
      'the same near the end of the time, when no more comes',
      { on: 'standard', allowance: supporter(1, null) },
      'You have used a lot of AI. About 1 more question for now.',
    ],
    [
      'that this is too little for Deep',
      { on: 'standard', wanted: 'deep', allowance: supporter(2) },
      'Too little is left for Deep now. You have used a lot of AI. About 2 more questions for now. More comes at 3:00 PM.',
    ],
    [
      'the free questions that a Supporter goes on with, when the allowance is used',
      { on: 'standard', left: left(5, 50), allowance: supporter(0) },
      '5 free questions left on Medium today.',
    ],
    [
      'the same to a member, whose allowance gets no more',
      { on: 'standard', left: left(5, 50), allowance: supporter(0, null) },
      '5 free questions left on Medium today.',
    ],
    [
      'the same on Quick, and the last ones of that level',
      { left: left(5, 2), allowance: supporter(0) },
      '2 free questions left on Quick today. 5 free questions left on Medium today.',
    ],
    [
      'the free questions that come before a low allowance',
      { on: 'standard', left: left(5, 50), allowance: supporter(4) },
      'You have used a lot of AI. About 4 more questions for now. More comes at 3:00 PM. 5 free questions left on Medium today.',
    ],
    [
      'only the lower level for Deep, while free questions with no count may still answer',
      { on: 'standard', wanted: 'deep', allowance: supporter(0) },
      'Too little is left for Deep now.',
    ],
    [
      'the time of more, when the count says that no free question is left',
      { on: 'standard', left: left(0, 0), allowance: supporter(0) },
      'You have used all of your AI for now. More comes at 3:00 PM.',
    ],
    [
      'one count of the last free questions',
      { on: 'standard', left: left(3, 50), allowance: supporter(0) },
      '3 free questions left on Medium today.',
    ],
    [
      'only the allowance for a question on Deep, which no free one pays',
      { on: 'deep', wanted: 'deep', left: left(5, 50), allowance: supporter(4) },
      'You have used a lot of AI. About 4 more questions for now. More comes at 3:00 PM.',
    ],
    [
      'one time to wait for, when the free ones are used up too',
      { ...out, allowance: supporter(0) },
      'You have used all of your AI for now. More comes at 3:00 PM. Quick still answers.',
    ],
    [
      'the free questions, when they are back before the allowance',
      { ...out, allowance: supporter(0, BACK + 3_600_000) },
      'You have used all of your AI for now. More comes at 4:00 PM. Quick still answers.',
    ],
    [
      'that Deep is for Supporters',
      { on: 'standard', wanted: 'deep', allowance: { ...NO_ALLOWANCE, givesDeep: true } },
      'Deep is for Supporters.',
    ],
  ] as const)('says %s', (_name, effort, text) => {
    expect(line(effort)?.textContent?.replace(/\s+/gu, ' ').trim()).toBe(text);
  });

  it('names the network of an account that has questions of its own left', () => {
    const effort = { ...out, left: { ...left(0, 9), network: true as const } };
    expect(line(effort)?.textContent).toMatch(
      /^The free questions on Medium are used up on your network\. They are back at /
    );
  });

  it('keeps the focus on the line when its link to Quick goes', () => {
    const element = line({
      ...out,
      on: 'standard',
      wanted: 'standard',
      price: 1,
      usedUp: free.usedUp,
      credits: credits(3),
    });
    const link = screen.getByRole('button', { name: 'Use Quick for free' });
    link.focus();
    fireEvent.click(link);
    expect(onUseQuick).toHaveBeenCalledOnce();
    expect(element).toHaveFocus();
  });

  it.each([
    [
      'Deep',
      { on: 'standard', wanted: 'deep' },
      'deep',
      'Deep is for Supporters. Become a Supporter',
    ],
    [
      'the used questions of the day',
      out,
      'question',
      'You used your 15 free questions on Medium. They are back at 4:00 PM. Quick still answers. Become a Supporter',
    ],
  ] as const)('leads to Supporter time from %s', (_name, effort, from, text) => {
    const allowance = { ...NO_ALLOWANCE, givesDeep: true, timeHelps: true };
    const shown = line({ ...effort, allowance }, support);
    expect(shown?.textContent?.replace(/\s+/gu, ' ').trim()).toBe(text);
    fireEvent.click(screen.getByRole('button', { name: 'Become a Supporter' }));
    expect(support.open).toHaveBeenLastCalledWith(from);
  });

  it('has no line for a used allowance while the free questions have no count', () => {
    expect(hasEffortLine({ ...free, on: 'standard', allowance: supporter(0) })).toBe(false);
    expect(hasEffortLine({ ...free, ...out, allowance: supporter(0) })).toBe(true);
  });

  it('asks for no more time while free questions are left', () => {
    line({ on: 'standard', left: left(3, 50), allowance: supporter(0) }, support);
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });

  it('opens the offer', () => {
    line({ usedUp, credits: credits(0) });
    fireEvent.click(screen.getByRole('button', { name: 'Get credits' }));
    expect(onGetCredits).toHaveBeenCalledOnce();
  });
});
