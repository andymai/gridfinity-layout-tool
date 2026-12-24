import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import postcss from 'postcss';
import { DEFAULT_PREVIEW_COLOR } from '@/features/bin-designer/hooks/usePreviewColor';
import { SCENE_HIGHLIGHT } from '@/shared/utils/sceneHighlight';
import { describe, it, expect } from 'vitest';

const SRC_DIR = resolve(import.meta.dirname, '../..');

function tokens(file: string, selector: string): Record<string, string> {
  const root = postcss.parse(readFileSync(resolve(SRC_DIR, file), 'utf8'));
  const values: Record<string, string> = {};
  root.each((node) => {
    if (node.type !== 'rule' || node.selector !== selector) return;
    node.walkDecls((decl) => {
      values[decl.prop] = decl.value;
    });
  });
  return values;
}

function luminance(hex: string): number {
  const match = /^#([0-9a-f]{6})$/i.exec(hex.trim());
  if (!match) throw new Error(`not a 6-digit hex colour: ${hex}`);
  const [r, g, b] = [0, 2, 4].map((i) => {
    const c = parseInt(match[1].slice(i, i + 2), 16) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

const THEMES = [
  { name: 'dark', file: 'index.css', selector: ':root' },
  { name: 'light', file: 'shell/styles/themes.css', selector: "html[data-theme='light']" },
];
const PAIRS = [
  {
    text: '--text-tertiary',
    surfaces: ['--bg-primary', '--bg-secondary', '--bg-elevated', '--bg-hover'],
  },
  { text: '--text-secondary', surfaces: ['--bg-active'] },
];

describe('theme text contrast', () => {
  it.each(THEMES)(
    'keeps $name muted text at WCAG AA on each surface it uses',
    ({ file, selector }) => {
      const theme = tokens(file, selector);
      for (const { text, surfaces } of PAIRS) {
        expect(theme[text], text).toBeDefined();
        for (const surface of surfaces) {
          expect(theme[surface], surface).toBeDefined();
          expect(
            contrast(theme[text], theme[surface]),
            `${text} on ${surface}`
          ).toBeGreaterThanOrEqual(4.5);
        }
      }
    }
  );
});

describe('quiet chrome', () => {
  const QUIET = "html[data-accent='amber'][data-chrome='quiet']";
  const CASES = [
    { ...THEMES[0], quiet: QUIET },
    { ...THEMES[1], quiet: "html[data-theme='light'][data-accent='amber'][data-chrome='quiet']" },
  ];

  it.each(CASES)('keeps controls readable on the $name theme', ({ file, selector, quiet }) => {
    const theme = tokens(file, selector);
    const chrome = tokens('shell/styles/themes.css', quiet);
    for (const fill of ['--color-primary', '--color-primary-hover']) {
      expect(contrast(chrome['--text-on-accent'], chrome[fill]), fill).toBeGreaterThanOrEqual(4.5);
      expect(contrast(chrome['--accent-knob'], chrome[fill]), fill).toBeGreaterThanOrEqual(3);
      for (const surface of ['--bg-primary', '--bg-secondary', '--bg-elevated']) {
        expect(contrast(chrome[fill], theme[surface]), `${fill} on ${surface}`).toBeGreaterThan(3);
      }
    }
  });

  it('marks a selection in 2D drawings with the 3D highlight', () => {
    const drawing = tokens('shell/styles/themes.css', `${QUIET} [data-drawing]`);
    expect(drawing['--color-accent']).toBe(SCENE_HIGHLIGHT);
  });

  it('keeps the focus ring visible on toasts, which are dark in both themes', () => {
    const surface = tokens('shell/styles/themes.css', `${QUIET} [data-dark-surface]`);
    expect(contrast(surface['--focus-ring'], '#1c1b18')).toBeGreaterThanOrEqual(3);
    expect(contrast(surface['--focus-ring'], '#7f1d1d')).toBeGreaterThanOrEqual(3);
  });

  it('rings a focused cell in two tones, so one shows on any bin color', () => {
    const focus = tokens('shell/styles/themes.css', `${QUIET} [data-bin-cell]:focus-visible`);
    expect(focus['--focus-ring']).toBe('#000000');
  });

  it.each([
    { name: 'dark', selector: `${QUIET} [data-drawing]` },
    { name: 'light', selector: `${CASES[1].quiet} [data-drawing]` },
    { name: 'on a blue bin', selector: `${QUIET} [data-drawing][data-drawing='on-blue']` },
  ])('keeps a mark in a 2D drawing visible: $name', ({ name, selector }) => {
    const drawing = tokens('shell/styles/themes.css', selector);
    const accent = drawing['--color-accent'];
    expect(contrast(drawing['--color-on-accent'], accent)).toBeGreaterThanOrEqual(4.5);
    if (name === 'light') {
      expect(contrast(accent, DEFAULT_PREVIEW_COLOR)).toBeGreaterThanOrEqual(3);
    }
  });
});
