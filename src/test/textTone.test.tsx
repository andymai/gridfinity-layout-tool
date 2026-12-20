import { describe, it, expect } from 'vitest';
import { liveTextInDisabledTone } from './textTone';

const mount = (html: string): HTMLElement => {
  const root = document.createElement('div');
  root.innerHTML = html;
  return root;
};

const texts = (root: HTMLElement): string[] =>
  liveTextInDisabledTone(root).map((element) => element.textContent?.trim() ?? '');

describe('liveTextInDisabledTone', () => {
  it('finds text with the disabled class, the disabled colour, or a container with either', () => {
    const root = mount(`
      <p class="text-xs text-content-disabled">own class</p>
      <p style="color: var(--text-disabled)">inline colour</p>
      <div class="text-content-disabled"><span>inherited</span></div>
    `);
    expect(texts(root)).toEqual(['own class', 'inline colour', 'inherited']);
  });

  it('skips a nearer colour, a disabled control, and decorative text', () => {
    const root = mount(`
      <div class="text-content-disabled"><span class="text-content-tertiary">nearer</span></div>
      <button disabled class="text-content-disabled">off</button>
      <span class="text-content-disabled" aria-hidden="true">—</span>
      <span class="text-content-disabled"><svg></svg></span>
    `);
    expect(texts(root)).toEqual([]);
  });
});
