import { afterEach, expect, it, vi } from 'vitest';
import { act, render, screen } from '@testing-library/react';
import { useRoomForViewCube } from './useRoomForViewCube';

let resize: (height: number) => void = () => {};
vi.stubGlobal(
  'ResizeObserver',
  class {
    constructor(onResize: (entries: readonly object[]) => void) {
      resize = (height) => act(() => onResize([{ contentRect: { height } }]));
    }
    observe(): void {}
    disconnect(): void {}
  }
);
afterEach(() => vi.unstubAllGlobals());

function Preview({ isMobile = false }: { isMobile?: boolean }) {
  const [ref, hasRoom] = useRoomForViewCube(isMobile);
  return <output ref={ref}>{hasRoom ? 'cube' : 'no cube'}</output>;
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
