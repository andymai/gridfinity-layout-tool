import { useRef, useState } from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { revealControl, useRevealWithin } from './showMe';

function Fold({ onOpen, shown }: { onOpen: () => void; shown: boolean }) {
  const ref = useRef<HTMLDivElement>(null);
  useRevealWithin(ref, onOpen);
  return shown ? (
    <div ref={ref}>
      <span>inside</span>
    </div>
  ) : null;
}

describe('useRevealWithin', () => {
  it('opens for a reveal from inside its root, and not for one from outside', () => {
    const onOpen = vi.fn();
    render(
      <>
        <Fold onOpen={onOpen} shown />
        <span>outside</span>
      </>
    );
    revealControl(screen.getByText('outside'));
    expect(onOpen).not.toHaveBeenCalled();
    revealControl(screen.getByText('inside'));
    expect(onOpen).toHaveBeenCalledOnce();
  });

  it('listens on a root that mounts after the first render', () => {
    const onOpen = vi.fn();
    function Late() {
      const [shown, setShown] = useState(false);
      return (
        <>
          <button type="button" onClick={() => setShown(true)}>
            Show
          </button>
          <Fold onOpen={onOpen} shown={shown} />
        </>
      );
    }
    render(<Late />);
    fireEvent.click(screen.getByRole('button', { name: 'Show' }));
    revealControl(screen.getByText('inside'));
    expect(onOpen).toHaveBeenCalledOnce();
  });
});
