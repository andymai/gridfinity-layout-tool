import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import postcss from 'postcss';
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

describe('accent fill contrast', () => {
  const ACCENTS = ['amber', 'rose', 'fuchsia', 'emerald', 'sky', 'violet'];
  const SELECTORS = ACCENTS.flatMap((accent) => [
    `html[data-accent='${accent}']`,
    `html[data-theme='light'][data-accent='${accent}']`,
  ]);

  it.each(SELECTORS)('keeps a focus ring in the text color visible on the fill of %s', (name) => {
    const accent = tokens('shell/styles/themes.css', name);
    expect(contrast(accent['--text-on-accent'], accent['--color-primary'])).toBeGreaterThanOrEqual(
      3
    );
  });
});

describe('quiet chrome', () => {
  const QUIET = "html[data-accent='amber'] [data-chrome='quiet']";
  const CASES = [
    { ...THEMES[0], quiet: QUIET },
    { ...THEMES[1], quiet: "html[data-theme='light'][data-accent='amber'] [data-chrome='quiet']" },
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

  it('repeats every accent alias, which would otherwise stay amber', () => {
    const changed = new Set(Object.keys(tokens('shell/styles/themes.css', QUIET)));
    const aliases = Object.entries(tokens('index.css', ':root'));
    const themed: [string, string][] = [];
    postcss
      .parse(readFileSync(resolve(SRC_DIR, 'index.css'), 'utf8'))
      .walkAtRules('theme', (rule) => {
        rule.walkDecls((decl) => {
          themed.push([decl.prop, decl.value]);
        });
      });
    const missing = [...aliases, ...themed]
      .filter(([name]) => /accent|primary|focus-ring$/.test(name))
      .filter(([, value]) => [...changed].some((name) => value.includes(`var(${name})`)))
      .map(([name]) => name)
      .filter((name) => !changed.has(name));
    expect(missing).toEqual([]);
  });

  it('never reaches past the 3D view, so a page keeps its accent', () => {
    const css = postcss.parse(readFileSync(resolve(SRC_DIR, 'shell/styles/themes.css'), 'utf8'));
    const selectors: string[] = [];
    css.walkRules((rule) => {
      if (rule.selector.includes('data-chrome')) selectors.push(rule.selector);
    });
    expect(selectors.length).toBeGreaterThan(0);
    for (const selector of selectors) expect(selector).toMatch(/^html\S* \[data-chrome='quiet'\]/);
  });

  it('rings a focused cell in two tones, so one shows on any bin color', () => {
    const cell = tokens('index.css', '[data-bin-cell]:focus-visible');
    expect(cell['--focus-ring']).toBe('#000000');
    expect(cell['box-shadow']).toContain('#ffffff');
  });

  it('keeps the focus ring visible on the touch hint, which is dark in both themes', () => {
    const surface = tokens('shell/styles/themes.css', `${QUIET} [data-dark-surface]`);
    expect(contrast(surface['--focus-ring'], '#1c1b18')).toBeGreaterThanOrEqual(3);
  });
});
