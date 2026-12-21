// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import { PaneBar } from './PaneBar';

describe('PaneBar', () => {
  it('stays at the top of its side while the side scrolls', () => {
    render(<PaneBar>Copy to</PaneBar>);
    expect(screen.getByText('Copy to')).toHaveClass('sticky', 'top-0');
  });
});
