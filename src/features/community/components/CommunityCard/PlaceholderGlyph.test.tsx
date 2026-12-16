import { render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { PlaceholderGlyph } from './PlaceholderGlyph';

describe('PlaceholderGlyph', () => {
  it('stays out of the accessibility tree, so a card reads as its name alone', () => {
    const { container, queryByRole } = render(<PlaceholderGlyph />);
    expect(container.querySelector('svg')).toHaveAttribute('aria-hidden', 'true');
    expect(queryByRole('img')).not.toBeInTheDocument();
  });
});
