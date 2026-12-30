import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { offerPreviewAnswer, usePreviewAnswer } from '@/shared/askAi/previewAnswer';
import { usePreviewNotReady } from './usePreviewNotReady';

const MESSAGE = "This change isn't applied yet. Apply it to export it.";

describe('usePreviewNotReady', () => {
  beforeEach(() => usePreviewAnswer.setState({ answer: null }));

  it('has no action while no card offers an answer', () => {
    const { result } = renderHook(() => usePreviewNotReady());
    expect(result.current).toEqual({ message: MESSAGE, actions: [] });
  });

  it('gives the answers of the card, Apply first', () => {
    const apply = vi.fn();
    const discard = vi.fn();
    const { result } = renderHook(() => usePreviewNotReady());
    act(() => {
      offerPreviewAnswer({ applyLabel: 'Apply', apply, discard, focusChat: null });
    });
    expect(result.current).toEqual({
      message: MESSAGE,
      actions: [
        { label: 'Apply', onClick: apply, primary: true },
        { label: "Don't apply", onClick: discard },
      ],
    });
  });

  it('turns an answer off that is already on its way', () => {
    act(() => {
      offerPreviewAnswer({ applyLabel: 'Apply', apply: null, discard: null, focusChat: null });
    });
    const { result } = renderHook(() => usePreviewNotReady());
    expect(result.current).toMatchObject({ actions: [{ onClick: null }, { onClick: null }] });
  });
});
