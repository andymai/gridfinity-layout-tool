import { RuleTester } from 'eslint';
// @ts-expect-error -- JS rule, no .d.ts; loaded for behavior tests only.
import rule from '../eslint-rules/restricted-syntax.js';

const tester = new RuleTester({
  languageOptions: { ecmaVersion: 2022, sourceType: 'module' },
});

const REACT_LAZY = {
  selector:
    'CallExpression[callee.type="MemberExpression"][callee.property.name="lazy"][callee.object.name="React"]',
  message: 'Use lazyWithRetry()',
};
const GRID_SIZE_MATH = {
  selector:
    "BinaryExpression > MemberExpression[object.name='GRIDFINITY'][property.name='GRID_SIZE']",
  message: 'Use binDimensions()',
};

tester.run('restricted-syntax', rule, {
  valid: [
    { code: `import { lazy } from './lazy'; export const A = lazy(load);`, options: [REACT_LAZY] },
    { code: `export const size = GRIDFINITY.GRID_SIZE;`, options: [GRID_SIZE_MATH] },
    { code: `export const w = 3 * GRIDFINITY.GRID_SIZE;` },
  ],
  invalid: [
    {
      code: `export const A = React.lazy(load);`,
      options: [REACT_LAZY],
      errors: [{ message: 'Use lazyWithRetry()' }],
    },
    {
      code: `export const w = 3 * GRIDFINITY.GRID_SIZE + React.lazy(load);`,
      options: [REACT_LAZY, GRID_SIZE_MATH],
      errors: [{ message: 'Use binDimensions()' }, { message: 'Use lazyWithRetry()' }],
    },
    {
      code: `debugger;`,
      options: ['DebuggerStatement'],
      errors: [{ message: "Using 'DebuggerStatement' is not allowed." }],
    },
    {
      code: `export const t = this;`,
      options: [{ selector: 'ThisExpression' }],
      errors: [{ message: "Using 'ThisExpression' is not allowed." }],
    },
  ],
});
