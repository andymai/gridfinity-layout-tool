import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { useTwoClickDelete } from '../TwoClickDeleteButton';
import { renderHook, act } from '@testing-library/react';

describe('useTwoClickDelete hook', () => {
  it('starts in non-confirming state', () => {
    const onDelete = vi.fn();
    const { result } = renderHook(() => useTwoClickDelete(onDelete));

    expect(result.current.isConfirming).toBe(false);
  });

  it('transitions to confirming state on first click', () => {
    const onDelete = vi.fn();
    const { result } = renderHook(() => useTwoClickDelete(onDelete));

    act(() => {
      result.current.handleClick();
    });

    expect(result.current.isConfirming).toBe(true);
    expect(onDelete).not.toHaveBeenCalled();
  });

  it('calls onDelete on second click and resets', () => {
    const onDelete = vi.fn();
    const { result } = renderHook(() => useTwoClickDelete(onDelete));

    act(() => {
      result.current.handleClick();
    });
    act(() => {
      result.current.handleClick();
    });

    expect(onDelete).toHaveBeenCalledTimes(1);
    expect(result.current.isConfirming).toBe(false);
  });

  it('resets confirming state when reset is called', () => {
    const onDelete = vi.fn();
    const { result } = renderHook(() => useTwoClickDelete(onDelete));

    act(() => {
      result.current.handleClick();
    });
    expect(result.current.isConfirming).toBe(true);

    act(() => {
      result.current.reset();
    });
    expect(result.current.isConfirming).toBe(false);
  });
});
