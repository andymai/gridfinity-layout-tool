import i18next from 'eslint-plugin-i18next';
import tseslint from 'typescript-eslint';
import { defineConfig } from 'eslint/config';

// oxlint (.oxlintrc.json) runs every other lint rule. This one stays in ESLint
// because it reads TypeScript types: it accepts a literal whose contextual type
// is a string-literal union, such as `handleAlign('left')`, and oxlint gives JS
// plugins no type information.

// Words that read the same in every language: technical terms, units, names, keys.
const UNTRANSLATED_WORDS = [
  'Gridfinity',
  'STL',
  '3MF',
  'PLA',
  'JSON',
  'TSV',
  'CSV',
  '3D',
  'mm',
  'px',
  'u',
  'U',
  'm',
  'h',
  'x',
  'pcs',
  'g',
  'ø',
  // Axis and size letters on the editors' number fields
  'X',
  'Y',
  'W',
  // CSS and SVG values
  'normal',
  '0.02em',
  'xMidYMid meet',
  'xMinYMin meet',
  'xMinYMid meet',
  'xMidYMax meet',
  'Zack Freedman',
  'Andy Aragon',
  // Keys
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
];

// Text that holds no other letters than these words, so punctuation and numbers
// around a translated value pass too. The plugin hands over a template's source,
// escapes and all.
const UNTRANSLATED = new RegExp(
  String.raw`^(?:[^\p{L}]|\\u[0-9a-fA-F]{4}|\\n|(?<!\p{L})(?:${UNTRANSLATED_WORDS.join('|')})(?!\p{L}))*$`,
  'u'
);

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
          'should-validate-template': true,
          'jsx-attributes': {
            include: [
              'title',
              'aria-label',
              'placeholder',
              'alt',
              // Props of the app's own components that show their text
              'actionLabel',
              'ariaLabel',
              'cancelText',
              'caption',
              'closeAriaLabel',
              'confirmText',
              'description',
              'detail',
              'hint',
              'info',
              'label',
              'message',
              'text',
              'valueSummary',
            ],
          },
          'jsx-components': {
            exclude: ['code', 'kbd', 'Kbd', 'pre'],
          },
          words: {
            exclude: [UNTRANSLATED],
          },
          callees: {
            exclude: [
              'getStaticTranslation',
              't',
              'console.log',
              'console.warn',
              'console.error',
              'Error',
              'TypeError',
            ],
          },
        },
      ],
    },
  },
]);
