/**
 * ESLint's core `no-restricted-syntax`, which oxlint does not implement: each
 * option is an AST selector and the message to report on a match.
 */

/** @type {import('eslint').Rule.RuleModule} */
const rule = {
  meta: {
    type: 'suggestion',
    docs: { description: 'Disallow AST shapes named by selector' },
    schema: {
      type: 'array',
      items: {
        type: 'object',
        properties: { selector: { type: 'string' }, message: { type: 'string' } },
        required: ['selector', 'message'],
        additionalProperties: false,
      },
    },
  },
  create(context) {
    const visitors = {};
    for (const { selector, message } of context.options) {
      visitors[selector] = (node) => {
        context.report({ node, message });
      };
    }
    return visitors;
  },
};

export default rule;
