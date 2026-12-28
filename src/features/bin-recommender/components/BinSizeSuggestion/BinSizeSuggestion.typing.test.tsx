import { act, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { gridUnits, heightUnits } from '@/core/types';
import { setupFakeTimers } from '@/test/testUtils';
import { trackEvent } from '@/shared/analytics/posthog';
import { BinSizeSuggestion } from '@/features/bin-recommender/components/BinSizeSuggestion';

vi.mock('@/features/bin-recommender/loadModel', async () => {
  const model = await import('@/features/bin-recommender/model.json');
  return { loadBinRecommenderModel: () => Promise.resolve(model.default) };
});
vi.mock('@/shared/analytics/posthog', () => ({
  trackEvent: vi.fn(),
  isAnalyticsActive: () => true,
}));

const drawer = { width: gridUnits(10), depth: gridUnits(8), height: heightUnits(12) };
const current = { width: gridUnits(1), depth: gridUnits(1), height: heightUnits(3) };

const hint = (label: string) => (
  <BinSizeSuggestion
    label={label}
    drawer={drawer}
    current={current}
    onApply={() => true}
    canFit={() => true}
  />
);

describe('BinSizeSuggestion while a person types', () => {
  let timers: ReturnType<typeof setupFakeTimers>;

  beforeEach(() => {
    timers = setupFakeTimers();
    vi.mocked(trackEvent).mockClear();
  });

  afterEach(() => {
    timers.cleanup();
  });

  const wait = (ms: number) =>
    act(async () => {
      timers.advanceTime(ms);
    });

  it('sends one bin_suggestion_shown for a label typed letter by letter', async () => {
    const { rerender } = render(hint(''));
    await wait(800);

    for (const label of ['s', 'sc', 'scr', 'scre', 'screw', 'screws']) {
      rerender(hint(label));
      await wait(150);
      expect(screen.queryByRole('button', { name: 'Apply' })).not.toBeInTheDocument();
    }
    expect(trackEvent).not.toHaveBeenCalled();

    await wait(800);
    expect(screen.getByRole('button', { name: 'Apply' })).toBeInTheDocument();
    expect(trackEvent).toHaveBeenCalledTimes(1);
    expect(trackEvent).toHaveBeenCalledWith(
      'bin_suggestion_shown',
      expect.objectContaining({ source: 'label', fits: true })
    );
  });
});
