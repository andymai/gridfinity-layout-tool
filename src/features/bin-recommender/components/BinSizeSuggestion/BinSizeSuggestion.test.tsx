import { render, screen, fireEvent } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { gridUnits, heightUnits } from '@/core/types';
import type { BinSizePrediction, BinSize } from '../../types';

vi.mock('../../useBinSizeSuggestion', () => ({ useBinSizeSuggestion: vi.fn() }));
const analytics = vi.hoisted(() => ({ active: true }));
vi.mock('@/shared/analytics/posthog', () => ({
  trackEvent: vi.fn(),
  isAnalyticsActive: () => analytics.active,
}));

import { useBinSizeSuggestion } from '../../useBinSizeSuggestion';
import { trackEvent } from '@/shared/analytics/posthog';
import { BinSizeSuggestion } from './BinSizeSuggestion';

const useSuggestion = vi.mocked(useBinSizeSuggestion);

const drawer = { width: gridUnits(10), depth: gridUnits(8), height: heightUnits(12) };
const current = { width: gridUnits(1), depth: gridUnits(1), height: heightUnits(3) };
const suggestion: BinSizePrediction = {
  size: { width: gridUnits(2), depth: gridUnits(2), height: heightUnits(3) },
  p: 0.6,
  n: 40,
  source: 'label',
};

function renderComponent(opts: { fits: boolean; onApply?: (size: BinSize) => boolean }) {
  // `onApply` reports whether the resize actually landed; the component only
  // tracks the apply event when it returns true. Defaulting to a bare `vi.fn()`
  // returned `undefined`, so that branch was unreachable in every test.
  const onApply = opts.onApply ?? vi.fn(() => true);
  return render(
    <BinSizeSuggestion
      label="screws"
      drawer={drawer}
      current={current}
      onApply={onApply}
      canFit={() => opts.fits}
    />
  );
}

describe('BinSizeSuggestion', () => {
  beforeEach(() => {
    useSuggestion.mockReset();
    vi.mocked(trackEvent).mockClear();
  });

  it('renders nothing when there is no suggestion', () => {
    useSuggestion.mockReturnValue(null);
    const { container } = renderComponent({ fits: true });
    expect(container).toBeEmptyDOMElement();
  });

  it('shows the size and an Apply button when the suggestion fits', () => {
    useSuggestion.mockReturnValue(suggestion);
    const onApply = vi.fn(() => true);
    renderComponent({ fits: true, onApply });
    expect(screen.getByText(/2×2×3/)).toBeInTheDocument();
    const apply = screen.getByRole('button', { name: 'Apply' });
    fireEvent.click(apply);
    expect(onApply).toHaveBeenCalledWith(suggestion.size);
  });

  // The component deliberately only counts an apply that landed — the resize
  // can fail if the layout changed between render and click. Both branches
  // were previously unreachable because the test's onApply returned undefined.
  it('tracks bin_suggestion_applied only when the resize succeeds', () => {
    useSuggestion.mockReturnValue(suggestion);
    renderComponent({ fits: true, onApply: vi.fn(() => true) });
    fireEvent.click(screen.getByRole('button', { name: 'Apply' }));
    expect(trackEvent).toHaveBeenCalledWith('bin_suggestion_applied', {
      source: suggestion.source,
      size: '2x2x3',
      fits: true,
    });
  });

  it('counts a hint once per page, however often it mounts', () => {
    const shown = () =>
      vi.mocked(trackEvent).mock.calls.filter(([name]) => name === 'bin_suggestion_shown');
    useSuggestion.mockReturnValue({
      ...suggestion,
      size: { ...suggestion.size, width: gridUnits(5) },
    });
    analytics.active = false;
    renderComponent({ fits: true }).unmount();
    expect(shown()).toHaveLength(0);

    analytics.active = true;
    renderComponent({ fits: true }).unmount();
    renderComponent({ fits: true }).unmount();
    expect(shown()).toHaveLength(1);
  });

  it('does not count a hint that does not fit, and counts it when it fits', () => {
    useSuggestion.mockReturnValue({
      ...suggestion,
      size: { ...suggestion.size, width: gridUnits(6) },
    });
    renderComponent({ fits: false }).unmount();
    expect(trackEvent).not.toHaveBeenCalled();

    renderComponent({ fits: true });
    expect(trackEvent).toHaveBeenCalledWith('bin_suggestion_shown', {
      source: 'label',
      size: '6x2x3',
      fits: true,
    });
  });

  it('does not track bin_suggestion_applied when the resize fails', () => {
    useSuggestion.mockReturnValue(suggestion);
    renderComponent({ fits: true, onApply: vi.fn(() => false) });
    fireEvent.click(screen.getByRole('button', { name: 'Apply' }));
    expect(trackEvent).not.toHaveBeenCalledWith('bin_suggestion_applied', expect.anything());
  });

  it('renders nothing when the size does not fit', () => {
    useSuggestion.mockReturnValue(suggestion);
    const { container } = renderComponent({ fits: false });
    expect(container).toBeEmptyDOMElement();
  });

  it('comes back when the size fits after a layout change, with the same label', () => {
    useSuggestion.mockReturnValue(suggestion);
    const hint = (fits: boolean) => (
      <BinSizeSuggestion
        label="screws"
        drawer={drawer}
        current={current}
        onApply={() => true}
        canFit={() => fits}
      />
    );
    const { container, rerender } = render(hint(true));
    rerender(hint(false));
    expect(container).toBeEmptyDOMElement();
    rerender(hint(true));
    expect(screen.getByRole('button', { name: 'Apply' })).toBeInTheDocument();
  });

  it('hides after dismissal', () => {
    useSuggestion.mockReturnValue(suggestion);
    renderComponent({ fits: true });
    fireEvent.click(screen.getByRole('button', { name: /Dismiss/i }));
    expect(screen.queryByText(/2×2×3/)).not.toBeInTheDocument();
    expect(trackEvent).toHaveBeenCalledWith('bin_suggestion_dismissed', {
      source: 'label',
      size: '2x2x3',
      fits: true,
    });
  });
});
