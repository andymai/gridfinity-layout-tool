import { fireEvent, render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { DoneButton } from './DoneButton';

it('ends the tool', () => {
  const onClick = vi.fn();
  render(<DoneButton onClick={onClick} />);
  fireEvent.click(screen.getByRole('button', { name: 'Done' }));
  expect(onClick).toHaveBeenCalledOnce();
});
