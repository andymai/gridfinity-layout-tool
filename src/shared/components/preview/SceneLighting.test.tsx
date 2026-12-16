import { describe, expect, it, vi } from 'vitest';
import { render } from '@testing-library/react';
import { SceneLighting } from '@/shared/components/preview/SceneLighting';

vi.mock('@/shared/hooks/useThemeEffect', () => ({
  useThreeColors: () => ({ groundBounce: '#1a1a2e' }),
}));

describe('SceneLighting', () => {
  it('lights the ground in the theme colour, with two lamps above', () => {
    const { container } = render(<SceneLighting />);
    expect(container.querySelector('hemispherelight')?.getAttribute('args')).toContain('#1a1a2e');
    expect(container.querySelectorAll('directionallight')).toHaveLength(2);
  });
});
