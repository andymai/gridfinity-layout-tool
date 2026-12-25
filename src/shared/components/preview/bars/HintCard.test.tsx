import { fireEvent, render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { HintCard } from '@/shared/components/preview/bars/HintCard';

it('says its text and closes', () => {
  const onClose = vi.fn();
  render(
    <HintCard label="Gestures" closeLabel="Dismiss" onClose={onClose}>
      Drag to orbit
    </HintCard>
  );
  expect(screen.getByRole('status', { name: 'Gestures' })).toHaveTextContent('Drag to orbit');
  fireEvent.click(screen.getByRole('button', { name: 'Dismiss' }));
  expect(onClose).toHaveBeenCalledOnce();
});
