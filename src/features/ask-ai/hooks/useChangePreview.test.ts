import { beforeEach, describe, expect, it, vi } from 'vitest';
import { renderHook } from '@testing-library/react';
import type { Exchange, PreparedCall } from '@/agent/client/session';
import { useAskAiDecisions } from '../store/askAiDecisions';
import { useChangePreview } from './useChangePreview';

const plateChange: PreparedCall = {
  id: 'toolu_b',
  kind: 'change',
  title: 'Add magnets',
  preview: null,
  data: { tool: 'baseplate', input: {}, layoutId: 'desk', changes: [], params: {} },
  unavailable: false,
};

const layoutChange: PreparedCall = {
  id: 'toolu_l',
  kind: 'change',
  title: 'Add a bin',
  preview: null,
  data: { input: {}, layoutId: 'desk' },
  unavailable: false,
};

const exchange = (state: 'asking' | 'sending' | null, call = plateChange): Exchange =>
  ({
    id: 1,
    question: 'Magnets?',
    page: 'app/baseplate',
    status: state === null ? 'done' : 'asking',
    request: state === null ? null : { pending: {}, messages: [], calls: [call], state },
  }) as unknown as Exchange;

const adapter = () => ({
  place: () => 'app/baseplate',
  openDesign: () => null,
  preview: vi.fn(),
  clearPreview: vi.fn(),
});

beforeEach(() => useAskAiDecisions.setState({ decisions: {} }));

describe('useChangePreview', () => {
  it('shows a waiting change in its own tool, through Apply, and ends with the wait', () => {
    const tool = adapter();
    const { rerender } = renderHook(
      ({ exchanges }) => useChangePreview(exchanges, tool, 'baseplate'),
      { initialProps: { exchanges: [exchange('asking')] } }
    );
    expect(tool.preview).toHaveBeenCalledWith(plateChange);
    rerender({ exchanges: [exchange('sending')] });
    expect(tool.clearPreview).not.toHaveBeenCalled();
    rerender({ exchanges: [exchange(null)] });
    expect(tool.clearPreview).toHaveBeenCalledOnce();
  });

  it('shows a layout change while its card asks, and ends it with the answer', () => {
    const tool = adapter();
    const { rerender } = renderHook(
      ({ exchanges }) => useChangePreview(exchanges, tool, 'layout'),
      { initialProps: { exchanges: [exchange('asking', layoutChange)] } }
    );
    expect(tool.preview).toHaveBeenCalledWith(layoutChange);
    rerender({ exchanges: [exchange('sending', layoutChange)] });
    expect(tool.clearPreview).toHaveBeenCalledOnce();

    const late = adapter();
    renderHook(() => useChangePreview([exchange('sending', layoutChange)], late, 'layout'));
    expect(late.preview).not.toHaveBeenCalled();
  });

  it("shows nothing in another tool, and ends at once on Don't apply", () => {
    const other = adapter();
    renderHook(() => useChangePreview([exchange('asking')], other, 'layout'));
    expect(other.preview).not.toHaveBeenCalled();

    const tool = adapter();
    const { rerender } = renderHook(() =>
      useChangePreview([exchange('asking')], tool, 'baseplate')
    );
    expect(tool.preview).toHaveBeenCalledOnce();
    useAskAiDecisions.getState().record('toolu_b', { outcome: 'declined', summary: 'Add magnets' });
    rerender();
    expect(tool.clearPreview).toHaveBeenCalledOnce();
  });
});
