import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { RestoreFailedBanner } from './RestoreFailedBanner';

describe('RestoreFailedBanner', () => {
  it('says that the last design did not open and offers Retry', () => {
    const onRetry = vi.fn();
    render(<RestoreFailedBanner retrying={false} onRetry={onRetry} />);

    expect(screen.getByRole('alert')).toHaveTextContent(
      'Your last design could not be opened right now. Press Retry to try again.'
    );
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    expect(onRetry).toHaveBeenCalledTimes(1);
  });

  it('disables Retry while a retry runs', () => {
    render(<RestoreFailedBanner retrying onRetry={vi.fn()} />);

    expect(screen.getByRole('button', { name: /Retry/ })).toBeDisabled();
  });
});
