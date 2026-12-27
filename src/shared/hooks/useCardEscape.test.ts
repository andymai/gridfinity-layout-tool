import { afterEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, renderHook } from '@testing-library/react';
import { useCardEscape } from './useCardEscape';

const underTheCard = vi.fn();

afterEach(() => {
  window.removeEventListener('keydown', underTheCard);
  underTheCard.mockReset();
});

describe('useCardEscape', () => {
  it('keeps the Escape that closes the card from the workspace under it', () => {
    const onEscape = vi.fn();
    window.addEventListener('keydown', underTheCard);
    const { unmount } = renderHook(() => useCardEscape(onEscape));

    fireEvent.keyDown(document.body, { key: 'Escape' });
    expect(onEscape).toHaveBeenCalledOnce();
    expect(underTheCard).not.toHaveBeenCalled();

    unmount();
    fireEvent.keyDown(document.body, { key: 'Escape' });
    expect(onEscape).toHaveBeenCalledOnce();
    expect(underTheCard).toHaveBeenCalledOnce();
  });

  it('leaves Escape to a panel that opens after the card', () => {
    const onEscape = vi.fn();
    const closePanel = vi.fn((e: KeyboardEvent) => e.preventDefault());
    renderHook(() => useCardEscape(onEscape));
    document.addEventListener('keydown', closePanel);

    fireEvent.keyDown(document.body, { key: 'Escape' });
    document.removeEventListener('keydown', closePanel);

    expect(closePanel).toHaveBeenCalledOnce();
    expect(onEscape).not.toHaveBeenCalled();
  });

  it('leaves other keys alone', () => {
    const onEscape = vi.fn();
    window.addEventListener('keydown', underTheCard);
    renderHook(() => useCardEscape(onEscape));

    fireEvent.keyDown(document.body, { key: 'Delete' });

    expect(onEscape).not.toHaveBeenCalled();
    expect(underTheCard).toHaveBeenCalledOnce();
  });
});
