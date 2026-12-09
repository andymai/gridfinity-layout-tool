import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';
import type { PlanView } from '@/agent/contract';
import { useAskAiPrefs } from '../../store/askAiPrefs';
import { AskAiPlanCard } from './AskAiPlanCard';

const plan: PlanView = {
  handle: '0a1b2c3d',
  title: 'Workbench',
  grid: { width: 6, depth: 4 },
  bins: [
    { label: 'Pliers', x: 0, y: 0, width: 3, depth: 2, layer: 1, color: '#3b82f6' },
    { label: 'Bits', x: 3, y: 0.5, width: 1, depth: 1, layer: 2, color: '#22c55e' },
  ],
  stashed: [{ label: 'Saw', reason: 'too long' }],
  link: 'https://gridfinitylayouttool.com/#plan=v1.abc',
};

const OPENED_KEY = 'gridfinity:ask-ai-plan-opened-once';
const HINT = 'It opens as a preview. Save it to keep it as a new layout.';

beforeEach(() => {
  localStorage.removeItem(OPENED_KEY);
  useAskAiPrefs.setState({ openedPlanOnce: false });
});

describe('AskAiPlanCard', () => {
  it('says in the card what the preview does, until the reader opened a plan once', () => {
    const { unmount } = render(<AskAiPlanCard plan={plan} onOpen={vi.fn()} />);
    expect(screen.queryByRole('tooltip')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Open as preview' })).toHaveAccessibleDescription(
      HINT
    );
    unmount();
    useAskAiPrefs.setState({ openedPlanOnce: true });
    render(<AskAiPlanCard plan={plan} onOpen={vi.fn()} />);
    expect(screen.queryByText(HINT)).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Open as preview' })).not.toHaveAttribute(
      'aria-describedby'
    );
  });

  it('drops the note when a plan opens in another tab', () => {
    render(<AskAiPlanCard plan={plan} onOpen={vi.fn()} />);
    localStorage.setItem(OPENED_KEY, '1');
    act(() => {
      window.dispatchEvent(new StorageEvent('storage', { key: OPENED_KEY, newValue: '1' }));
    });
    expect(screen.queryByText(HINT)).not.toBeInTheDocument();
  });

  it('captions the plan once, and opens it as a preview', () => {
    const onOpen = vi.fn();
    render(<AskAiPlanCard plan={plan} onOpen={onOpen} />);
    expect(screen.getByText('6 × 4 units · 2 bins · 1 in the stash')).toBeInTheDocument();
    expect(screen.getByText('Workbench')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Open as preview' }));
    expect(onOpen).toHaveBeenCalledWith(plan);
  });

  it('counts the bins that are designs of the reader in the caption', () => {
    render(<AskAiPlanCard plan={{ ...plan, designBins: 2 }} onOpen={vi.fn()} />);
    expect(
      screen.getByText('6 × 4 units · 2 bins · 1 in the stash · 2 of your designs')
    ).toBeInTheDocument();
  });

  it('lists each bin in words beside the drawing, for a screen reader', () => {
    render(<AskAiPlanCard plan={plan} onOpen={vi.fn()} />);
    const items = screen.getAllByRole('listitem').map((item) => item.textContent);
    expect(items).toEqual([
      'Pliers: 3 × 2, at 0, 0',
      'Bits: 1 × 1, at 3, 0.5, on layer 2',
      'Saw: in the stash, too long',
    ]);
  });
});
