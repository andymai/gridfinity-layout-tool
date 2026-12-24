import { render, screen } from '@testing-library/react';
import { expect, it } from 'vitest';
import { EstimateLine } from './EstimateLine';

it('gives the time in hours and the weight in whole grams, and says when there is no lid in it', () => {
  const estimate = { printTimeMinutes: 135, gramsFilament: 62.6 };
  const { rerender } = render(<EstimateLine estimate={estimate} />);
  expect(screen.getByText('About 2h 15m to print · 63 g')).toBeInTheDocument();
  rerender(<EstimateLine estimate={estimate} withoutLid />);
  expect(screen.getByText('About 2h 15m to print · 63 g, without the lid')).toBeInTheDocument();
});
