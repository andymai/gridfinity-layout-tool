import { act, fireEvent, render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { LayoutExportOffer } from '@/features/bin-designer/components/LayoutExportOffer';

it('offers all bins, and takes one click at a time', async () => {
  let finish = (): void => undefined;
  const onOpen = vi.fn(() => new Promise<void>((resolve) => (finish = resolve)));
  render(<LayoutExportOffer count={12} onOpen={onOpen} />);
  expect(screen.getByText(/One ZIP holds the bins of this layout/)).toBeInTheDocument();

  const button = screen.getByRole('button', { name: 'Download all 12 bins of this layout' });
  fireEvent.click(button);
  expect(button).toBeDisabled();
  fireEvent.click(button);
  expect(onOpen).toHaveBeenCalledTimes(1);

  await act(async () => finish());
  expect(button).toBeEnabled();
});
