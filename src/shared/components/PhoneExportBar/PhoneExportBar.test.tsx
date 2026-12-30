import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { PhoneExportBar } from './PhoneExportBar';

describe('PhoneExportBar', () => {
  it.each([false, true])('runs its action, also during an export (%s)', (busy) => {
    const onClick = vi.fn();
    render(<PhoneExportBar onClick={onClick} busy={busy} />);

    fireEvent.click(screen.getByRole('button', { name: /Export/ }));
    expect(onClick).toHaveBeenCalledOnce();
  });
});
