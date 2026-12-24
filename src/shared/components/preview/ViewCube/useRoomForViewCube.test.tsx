import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { act, render, screen } from '@testing-library/react';
import { useRoomForViewCube } from './useRoomForViewCube';

let resize: (height: number, width?: number) => void = () => {};
beforeEach(() => {
  vi.stubGlobal(
    'ResizeObserver',
    class {
      constructor(onResize: (entries: readonly object[]) => void) {
        resize = (height, width = 900) => act(() => onResize([{ contentRect: { height, width } }]));
      }
      observe(): void {}
      disconnect(): void {}
    }
  );
});
afterEach(() => vi.unstubAllGlobals());

function Preview({ isMobile = false }: { isMobile?: boolean }) {
  const [ref, hasRoom, isNarrow] = useRoomForViewCube(isMobile);
  return (
    <output ref={ref}>
      {hasRoom ? 'cube' : 'no cube'}
      {isNarrow && ', narrow'}
    </output>
  );
}

it('leaves a low preview and a phone without a cube, however high the window is', () => {
  const { rerender } = render(<Preview />);
  resize(425);
  expect(screen.getByRole('status')).toHaveTextContent('no cube');
  resize(600);
  expect(screen.getByRole('status')).toHaveTextContent(/^cube$/);
  rerender(<Preview isMobile />);
  expect(screen.getByRole('status')).toHaveTextContent('no cube');
});

it('goes by the width of the preview for a narrow one, not by the device', () => {
  const { rerender } = render(<Preview />);
  resize(600, 479);
  expect(screen.getByRole('status')).toHaveTextContent('cube, narrow');
  rerender(<Preview isMobile />);
  resize(600, 480);
  expect(screen.getByRole('status')).not.toHaveTextContent('narrow');
});
