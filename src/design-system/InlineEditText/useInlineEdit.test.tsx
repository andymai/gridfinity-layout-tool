import { describe, it, expect, vi } from 'vitest';
import { renderHook, act } from '@testing-library/react';
import { useInlineEdit } from './useInlineEdit';

const escape = (): React.KeyboardEvent =>
  ({ key: 'Escape', preventDefault: vi.fn() }) as unknown as React.KeyboardEvent;

describe('useInlineEdit', () => {
  it('starts with isEditing false', () => {
    const { result } = renderHook(() => useInlineEdit({ initialValue: 'test', onSave: vi.fn() }));

    expect(result.current.isEditing).toBe(false);
  });

  it('sets isEditing true when startEditing is called', () => {
    const { result } = renderHook(() => useInlineEdit({ initialValue: 'test', onSave: vi.fn() }));

    act(() => {
      result.current.startEditing();
    });

    expect(result.current.isEditing).toBe(true);
    expect(result.current.editingValue).toBe('test');
  });

  it('updates editingValue when handleChange is called', () => {
    const { result } = renderHook(() => useInlineEdit({ initialValue: 'test', onSave: vi.fn() }));

    act(() => {
      result.current.startEditing();
    });
    act(() => {
      result.current.handleChange('new value');
    });

    expect(result.current.editingValue).toBe('new value');
  });

  it('calls onSave with trimmed value when handleFinish is called', () => {
    const onSave = vi.fn();
    const { result } = renderHook(() => useInlineEdit({ initialValue: 'test', onSave }));

    act(() => {
      result.current.startEditing();
    });
    act(() => {
      result.current.handleChange('  new value  ');
    });
    act(() => {
      result.current.handleFinish();
    });

    expect(onSave).toHaveBeenCalledWith('new value');
    expect(result.current.isEditing).toBe(false);
  });

  it('does not call onSave if value unchanged', () => {
    const onSave = vi.fn();
    const { result } = renderHook(() => useInlineEdit({ initialValue: 'test', onSave }));

    act(() => {
      result.current.startEditing();
    });
    act(() => {
      result.current.handleFinish();
    });

    expect(onSave).not.toHaveBeenCalled();
    expect(result.current.isEditing).toBe(false);
  });

  it('does not call onSave if value is only whitespace', () => {
    const onSave = vi.fn();
    const { result } = renderHook(() => useInlineEdit({ initialValue: 'test', onSave }));

    act(() => {
      result.current.startEditing();
    });
    act(() => {
      result.current.handleChange('   ');
    });
    act(() => {
      result.current.handleFinish();
    });

    expect(onSave).not.toHaveBeenCalled();
  });

  it('finishes editing on Enter key', () => {
    const onSave = vi.fn();
    const { result } = renderHook(() => useInlineEdit({ initialValue: 'test', onSave }));

    act(() => {
      result.current.startEditing();
    });
    act(() => {
      result.current.handleChange('new value');
    });
    act(() => {
      result.current.handleKeyDown({ key: 'Enter' } as React.KeyboardEvent);
    });

    expect(onSave).toHaveBeenCalledWith('new value');
    expect(result.current.isEditing).toBe(false);
  });

  it('cancels editing on Escape key without saving', () => {
    const onSave = vi.fn();
    const { result } = renderHook(() => useInlineEdit({ initialValue: 'test', onSave }));

    act(() => {
      result.current.startEditing();
    });
    act(() => {
      result.current.handleChange('new value');
    });
    act(() => {
      result.current.handleKeyDown(escape());
    });

    expect(onSave).not.toHaveBeenCalled();
    expect(result.current.isEditing).toBe(false);
    expect(result.current.editingValue).toBe('test'); // Reset to initial
  });

  it('spends the Escape, so a dialog around the field stays open', () => {
    const { result } = renderHook(() => useInlineEdit({ initialValue: 'test', onSave: vi.fn() }));
    act(() => result.current.startEditing());
    const key = escape();
    act(() => result.current.handleKeyDown(key));
    expect(key.preventDefault).toHaveBeenCalledTimes(1);
  });

  it('resets editingValue to initialValue when startEditing is called', () => {
    const { result, rerender } = renderHook(
      ({ initialValue }) => useInlineEdit({ initialValue, onSave: vi.fn() }),
      { initialProps: { initialValue: 'test' } }
    );

    act(() => {
      result.current.startEditing();
    });
    act(() => {
      result.current.handleChange('changed');
    });
    act(() => {
      result.current.handleKeyDown(escape());
    });

    rerender({ initialValue: 'updated' });

    act(() => {
      result.current.startEditing();
    });

    expect(result.current.editingValue).toBe('updated');
  });

  it('saves the fallback when the trimmed input is empty', () => {
    const onSave = vi.fn();
    const { result } = renderHook(() =>
      useInlineEdit({ initialValue: 'test', onSave, fallback: 'Untitled' })
    );

    act(() => {
      result.current.startEditing();
    });
    act(() => {
      result.current.handleChange('   ');
    });
    act(() => {
      result.current.handleFinish();
    });

    expect(onSave).toHaveBeenCalledWith('Untitled');
  });

  it('ignores the blur that follows an Escape, so the discarded draft is not saved', () => {
    const onSave = vi.fn();
    const { result } = renderHook(() => useInlineEdit({ initialValue: 'test', onSave }));

    act(() => {
      result.current.startEditing();
    });
    act(() => {
      result.current.handleChange('abandoned');
    });
    act(() => {
      result.current.handleKeyDown(escape());
    });
    // Browsers (not jsdom) fire this when the focused input leaves the DOM, and
    // the handler still closes over the pre-Escape draft.
    act(() => {
      result.current.handleFinish();
    });

    expect(onSave).not.toHaveBeenCalled();
  });

  it('commits again after a revert once editing is re-entered', () => {
    const onSave = vi.fn();
    const { result } = renderHook(() => useInlineEdit({ initialValue: 'test', onSave }));

    act(() => {
      result.current.startEditing();
    });
    act(() => {
      result.current.handleKeyDown(escape());
    });
    act(() => {
      result.current.startEditing();
    });
    act(() => {
      result.current.handleChange('kept');
    });
    act(() => {
      result.current.handleFinish();
    });

    expect(onSave).toHaveBeenCalledWith('kept');
  });
});
