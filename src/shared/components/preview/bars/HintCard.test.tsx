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

it.each([
  [601, true],
  [640, true],
  [664, true],
  [667, true],
  [720, true],
  [721, false],
  [740, false],
  [844, false],
])('under two rows of buttons on a screen %i px high, is hidden: %s', (height, hidden) => {
  render(
    <HintCard closeLabel="Dismiss" onClose={vi.fn()}>
      Drag to orbit
    </HintCard>
  );
  const rule = /\[@media\(max-height:(\d+)px\)\]:\[:has\(\[data-second-row\]\)_&\]:hidden/;
  const limit = rule.exec(screen.getByRole('status').className)?.[1];
  expect(limit).toBeDefined();
  expect(height <= Number(limit)).toBe(hidden);
});
