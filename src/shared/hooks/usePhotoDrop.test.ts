import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import type { DragEvent } from 'react';
import { resetAllStores } from '@/test/testUtils';
import { usePhotoDrop } from '@/shared/hooks/usePhotoDrop';

const photo = new File(['x'], 'tools.png', { type: 'image/png' });
const notes = new File(['x'], 'notes.txt', { type: 'text/plain' });

function drag(files: File[], types = ['Files']): DragEvent<HTMLElement> {
  return {
    preventDefault: vi.fn(),
    dataTransfer: {
      files,
      types,
      items: files.map(({ type }) => ({ kind: 'file', type })),
      dropEffect: 'move',
    },
    currentTarget: document.body,
    relatedTarget: null,
  } as unknown as DragEvent<HTMLElement>;
}

beforeEach(() => resetAllStores());

describe('usePhotoDrop', () => {
  it('shows a photo over the element until the drag leaves it, and gives the first one dropped', () => {
    const onPhoto = vi.fn();
    const { result } = renderHook(() => usePhotoDrop(onPhoto));
    const over = drag([photo]);
    act(() => result.current.dropHandlers.onDragOver(over));
    expect(over.dataTransfer.dropEffect).toBe('copy');
    expect(result.current.dragging).toBe(true);
    act(() => result.current.dropHandlers.onDragLeave(drag([photo])));
    expect(result.current.dragging).toBe(false);
    act(() => result.current.dropHandlers.onDrop(drag([notes, photo])));
    expect(onPhoto).toHaveBeenCalledExactlyOnceWith(photo);
  });

  it('claims files that it does not take', () => {
    const { result } = renderHook(() => usePhotoDrop(null));
    const over = drag([photo]);
    const drop = drag([photo]);
    act(() => result.current.dropHandlers.onDragOver(over));
    expect(result.current.dragging).toBe(false);
    act(() => result.current.dropHandlers.onDrop(drop));
    expect(over.dataTransfer.dropEffect).toBe('none');
    expect(over.preventDefault).toHaveBeenCalledOnce();
    expect(drop.preventDefault).toHaveBeenCalledOnce();
  });

  it('leaves a drag of text alone, and every drag while it is off', () => {
    const onPhoto = vi.fn();
    const { result, rerender } = renderHook(({ on }) => usePhotoDrop(onPhoto, on), {
      initialProps: { on: true },
    });
    const text = drag([], ['text/plain']);
    act(() => result.current.dropHandlers.onDragOver(text));
    act(() => result.current.dropHandlers.onDrop(text));
    expect(text.dataTransfer.dropEffect).toBe('move');
    rerender({ on: false });
    const off = drag([photo]);
    act(() => result.current.dropHandlers.onDragOver(off));
    act(() => result.current.dropHandlers.onDrop(off));
    expect(text.preventDefault).not.toHaveBeenCalled();
    expect(off.preventDefault).not.toHaveBeenCalled();
    expect(onPhoto).not.toHaveBeenCalled();
  });
});
