import { render, screen } from '@testing-library/react';
import { expect, it } from 'vitest';
import { PreviewBottom } from './PreviewBottom';

it('holds the status, the notice, the tools and the corner', () => {
  render(<PreviewBottom status="Building" notice="Notice" tools="Tools" corner="Fit" />);
  for (const text of ['Building', /Notice/, /Tools/, 'Fit']) {
    expect(screen.getByText(text)).toBeInTheDocument();
  }
});
