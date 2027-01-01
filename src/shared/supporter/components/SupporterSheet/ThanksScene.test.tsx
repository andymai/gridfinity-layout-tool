import { render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { ThanksScene } from './ThanksScene';

describe('ThanksScene', () => {
  it('is hidden from screen readers, and has no stop for the keyboard', () => {
    const { container } = render(<ThanksScene />);
    expect(container.firstElementChild).toHaveAttribute('aria-hidden', 'true');
    expect(container.querySelector('title, a, button, [tabindex]')).toBeNull();
  });

  it('shares no clip and no glow with another one on the page', () => {
    const { container } = render(
      <>
        <ThanksScene />
        <ThanksScene />
      </>
    );
    const ids = [...container.querySelectorAll('clipPath, filter')].map(({ id }) => id);
    expect(ids.length).toBeGreaterThan(2);
    expect(new Set(ids).size).toBe(ids.length);
    const used = [...container.querySelectorAll('[clip-path], [filter]')].map(
      (painted) => painted.getAttribute('clip-path') ?? painted.getAttribute('filter')
    );
    expect(used.toSorted()).toEqual(ids.map((id) => `url(#${id})`).toSorted());
  });

  it('glows with a filter that Safari paints too', () => {
    const { container } = render(<ThanksScene />);
    const filter = container.querySelector('.thanks-scene__socket')?.getAttribute('filter');
    expect(filter).toMatch(/^url\(#.+\)$/);
    expect(container.querySelector('filter > feDropShadow')).not.toBeNull();
  });
});
