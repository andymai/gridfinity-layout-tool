import i18next from 'eslint-plugin-i18next';
import tseslint from 'typescript-eslint';
import { defineConfig } from 'eslint/config';

// oxlint (.oxlintrc.json) runs every other lint rule. This one stays in ESLint
// because it reads TypeScript types: it accepts a literal whose contextual type
// is a string-literal union, such as `handleAlign('left')`, and oxlint gives JS
// plugins no type information.

// i18next@6.1.5 anchors each words.exclude entry as a raw `^…$` regex source, so
// literal metacharacters (+, ., $, ~) must be escaped to match the intended text
// and to avoid crashing the linter on bare quantifiers like "+".
const literal = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

export default defineConfig([
  {
    files: ['src/**/*.tsx'],
    // Design-system primitives take translated labels through props, and tests
    // and locale files hold no copy to translate.
    ignores: ['src/design-system/**', '**/*.test.tsx', '**/test/**', '**/i18n/**'],
    plugins: { i18next },
    languageOptions: {
      parser: tseslint.parser,
      parserOptions: {
        project: 'tsconfig.app.json',
        tsconfigRootDir: import.meta.dirname,
      },
    },
    rules: {
      'i18next/no-literal-string': [
        'error',
        {
          mode: 'jsx-only',
          'jsx-attributes': {
            include: ['title', 'aria-label', 'placeholder', 'alt'],
          },
          'jsx-components': {
            exclude: ['code', 'kbd', 'Kbd', 'pre'],
          },
          words: {
            exclude: [
              // Symbols and punctuation
              '×',
              '·',
              '—',
              '→',
              '←',
              '↔',
              '↑',
              '↓',
              '½',
              '~',
              '•',
              '%',
              '+',
              '/',
              ', ',
              ':',
              // Technical terms kept in English
              'Gridfinity',
              'STL',
              '3MF',
              'PLA',
              'JSON',
              'TSV',
              'CSV',
              '3D',
              // Unit abbreviations and numeric fragments
              'mm',
              'px',
              'u',
              'm',
              'h',
              'x',
              'pcs',
              '.5',
              '+.5',
              'g',
              // Ordered-list markers and loading ellipsis (presentational, not translatable)
              '1.',
              '2.',
              '3.',
              '...',
              // CSS/SVG values
              'normal',
              '0.02em',
              '100%',
              'xMidYMid meet',
              'xMinYMin meet',
              'xMinYMid meet',
              'xMidYMax meet',
              // Currency symbol
              '$',
              // Numeric indicators
              '9+',
              // Brand names
              'Zack Freedman',
              'Andy Aragon',
              // Keyboard shortcuts displayed as-is
              'Ctrl',
              'Shift',
              'Esc',
              'Enter',
              'Space',
              'WASD',
              'H',
              'R',
              'V',
              'L',
              'M',
              // Arrow key display
              '↑↓←→',
            ].map(literal),
          },
          callees: {
            exclude: ['t', 'console.log', 'console.warn', 'console.error', 'Error', 'TypeError'],
          },
        },
      ],
    },
  },
]);
