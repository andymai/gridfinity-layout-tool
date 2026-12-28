import { describe, expect, it } from 'vitest';
import { SHORT_PAGE_CHARS, pageExcerpt } from './pageExcerpt.js';

const filler = 'Words that fill the page. '.repeat(80);
const PAGE = [
  '# Pick a bin {#pick-a-bin}',
  '',
  'The introduction.',
  '',
  '## Rules {#rules}',
  '',
  `The rules. ${filler}`,
  '',
  '### Heights {#heights}',
  '',
  'The heights.',
  '',
  '## Tools {#tools}',
  '',
  `The tools. ${filler}`,
  '',
  '## Cards {#cards}',
  '',
  'The cards.',
  '',
].join('\n');

describe('pageExcerpt', () => {
  it('gives the introduction and the asked sections in page order', () => {
    const text = pageExcerpt(PAGE, ['#cards', 'rules']);
    const at = ['# Pick a bin {#pick-a-bin}', 'The introduction.', '## Rules', '## Cards'].map(
      (part) => text.indexOf(part)
    );
    expect(at).toEqual([...at].sort((a, b) => a - b));
    expect(at).not.toContain(-1);
    expect(text).not.toContain('The tools.');
    expect(text).toContain('Sections left out: #tools.');
    expect(text).not.toContain('does not have each anchor');
  });

  it('opens the whole section for the anchor of a heading inside it', () => {
    const text = pageExcerpt(PAGE, ['#heights']);
    expect(text).toContain('The rules.');
    expect(text).toContain('The heights.');
    expect(text).toContain('Sections left out: #tools; #cards.');
  });

  it('reads an anchor at the end of a page address', () => {
    expect(pageExcerpt(PAGE, ['https://x.test/docs/pick#tools'])).toContain('The tools.');
  });

  it('names the sections of the page for an anchor that it does not have', () => {
    const text = pageExcerpt(PAGE, ['#nope', '#cards']);
    expect(text).toContain('The cards.');
    expect(text).toContain('This page does not have each anchor that you gave.');
    expect(text).toContain('Sections left out: #rules; #tools.');
    expect(pageExcerpt(PAGE, ['#nope'])).toContain('Sections left out: #rules; #tools; #cards.');
  });

  it('gives the page as it stands with no sections, with all of them, and for a short page', () => {
    expect(pageExcerpt(PAGE)).toBe(PAGE);
    expect(pageExcerpt(PAGE, [])).toBe(PAGE);
    expect(pageExcerpt(PAGE, ['#rules', '#tools', '#cards'])).toBe(PAGE);
    const short = '# A {#a}\n\n## B {#b}\n\nb\n\n## C {#c}\n\nc\n';
    expect(short.length).toBeLessThan(SHORT_PAGE_CHARS);
    expect(pageExcerpt(short, ['#b'])).toBe(short);
  });
});
