import { describe, expect, it } from 'vitest';
import { render } from '@testing-library/react';
import { AskAiGlyph } from './AskAiGlyph';

describe('AskAiGlyph', () => {
  it('draws each path as a stroke that assistive tech skips', () => {
    const { container } = render(<AskAiGlyph paths={['M2 2h12', 'M2 8h12']} />);
    const svg = container.querySelector('svg');
    expect(svg).toHaveAttribute('aria-hidden', 'true');
    expect(svg?.querySelectorAll('path')).toHaveLength(2);
  });
});
