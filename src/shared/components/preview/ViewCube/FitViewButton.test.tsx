import { expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { FitViewButton } from './FitViewButton';

it('fits the view, and shows its key only where there is a keyboard', () => {
  const onFit = vi.fn();
  const { rerender } = render(<FitViewButton onFit={onFit} showKey className="" />);
  const button = screen.getByRole('button', { name: /fit to view/i });
  expect(button).toHaveTextContent('F');
  expect(button).toHaveAttribute('aria-keyshortcuts', 'F');
  fireEvent.click(button);
  expect(onFit).toHaveBeenCalledOnce();
  rerender(<FitViewButton onFit={onFit} showKey={false} className="" />);
  expect(button.querySelector('kbd')).toBeNull();
});
