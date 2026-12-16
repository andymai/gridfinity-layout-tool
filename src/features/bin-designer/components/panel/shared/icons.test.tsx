import { describe, it, expect } from 'vitest';
import { render } from '@testing-library/react';
import { LinkIcon } from './icons';

describe('panel icons', () => {
  it('renders the link icon in both states', () => {
    const linked = render(<LinkIcon linked />);
    expect(linked.container.querySelector('svg')).not.toBeNull();
    const unlinked = render(<LinkIcon linked={false} />);
    // Broken-link state adds the strike-through line.
    expect(unlinked.container.querySelector('line')).not.toBeNull();
  });
});
