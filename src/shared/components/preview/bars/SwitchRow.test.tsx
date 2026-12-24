import { fireEvent, render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { SwitchRow } from './SwitchRow';

it('is a switch with a label and its shortcut', () => {
  const onChange = vi.fn();
  render(<SwitchRow label="Perspective" shortcut="P" checked onChange={onChange} />);
  const toggle = screen.getByRole('switch', { name: 'Perspective' });
  expect(toggle).toBeChecked();
  expect(screen.getByText('P')).toBeInTheDocument();
  fireEvent.click(toggle);
  expect(onChange).toHaveBeenCalledOnce();
});
