import { describe, it, expect } from 'vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { useRef, useState } from 'react';
import { useFocusAfterDelete } from './useFocusAfterDelete';

const remove = (id: string): boolean => fireEvent.click(screen.getByText(id));

function Harness() {
  const listRef = useRef<HTMLDivElement>(null);
  const [items, setItems] = useState([{ id: 'a' }, { id: 'b' }, { id: 'c' }]);
  const [focusedIndex, setFocusedIndex] = useState(0);
  const onDeleted = useFocusAfterDelete(listRef, items, focusedIndex);
  const removeItem = (id: string): void => {
    onDeleted(id);
    setItems((prev) => prev.filter((item) => item.id !== id));
  };
  return (
    <div role="dialog">
      <button disabled>Busy</button>
      <button>Close</button>
      <div ref={listRef} role="listbox">
        {items.map(({ id }, index) => (
          <div
            key={id}
            role="option"
            aria-selected={false}
            tabIndex={0}
            onFocus={() => setFocusedIndex(index)}
            onClick={() => removeItem(id)}
            onKeyDown={() => removeItem(id)}
          >
            {id}
          </div>
        ))}
      </div>
    </div>
  );
}

describe('useFocusAfterDelete', () => {
  it('moves to the next row, then to the one before, then to a button of the dialog', () => {
    render(<Harness />);
    act(() => screen.getByText('b').focus());
    remove('b');
    expect(screen.getByText('c')).toHaveFocus();
    remove('c');
    expect(screen.getByText('a')).toHaveFocus();
    remove('a');
    expect(screen.getByRole('button', { name: 'Close' })).toHaveFocus();
  });

  it('leaves the focus alone when it is elsewhere', () => {
    render(<Harness />);
    const close = screen.getByRole('button', { name: 'Close' });
    act(() => close.focus());
    remove('b');
    expect(close).toHaveFocus();
  });
});
