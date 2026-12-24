import { createRef } from 'react';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import type { PartBarHandle } from './PartBar';
import { PartBar } from './PartBar';

const handle = createRef<PartBarHandle>();

it('has a button for each thing that can be done', () => {
  const [onEdit, onAsk, onRemove] = [vi.fn(), vi.fn(), vi.fn()];
  const { rerender } = render(<PartBar handle={handle} label="Scoop" />);
  act(() => handle.current?.moveTo({ left: 100, right: 300, top: 200, bottom: 300 }));
  expect(screen.getByRole('toolbar', { name: 'Scoop' })).toBeVisible();
  expect(screen.queryAllByRole('button')).toEqual([]);
  rerender(<PartBar handle={handle} label="Scoop" {...{ onEdit, onAsk, onRemove }} />);
  for (const name of ['Edit', 'Ask AI', 'Remove']) {
    fireEvent.click(screen.getByRole('button', { name }));
  }
  expect([onEdit, onAsk, onRemove].map(({ mock }) => mock.calls.length)).toEqual([1, 1, 1]);
});

it('stays off the view cube, which is not part of the page', () => {
  const size = vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(1000);
  const height = vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(600);
  const at = (viewCube: boolean): string | undefined => {
    const { unmount } = render(<PartBar handle={handle} label="Scoop" viewCube={viewCube} />);
    act(() => handle.current?.moveTo({ left: 900, right: 980, top: 540, bottom: 580 }));
    const { transform } = screen.getByRole('toolbar').style;
    unmount();
    return transform;
  };
  expect(at(false)).toBe('translate(940px, 528px)');
  expect(at(true)).toBe('translate(940px, 452px)');
  size.mockRestore();
  height.mockRestore();
});
