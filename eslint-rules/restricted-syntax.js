/**
 * ESLint's core `no-restricted-syntax`, which oxlint does not implement. Each
 * option is an AST selector, or an object with a selector and the message to
 * report on a match.
 */

/** @type {import('eslint').Rule.RuleModule} */
const rule = {
  meta: {
    type: 'suggestion',
    docs: { description: 'Disallow AST shapes named by selector' },
    schema: {
      type: 'array',
      items: {
        oneOf: [
          { type: 'string' },
          {
            type: 'object',
            properties: { selector: { type: 'string' }, message: { type: 'string' } },
            required: ['selector'],
            additionalProperties: false,
          },
        ],
      },
      uniqueItems: true,
    },
    messages: { restrictedSyntax: '{{message}}' },
  },
  create(context) {
    const visitors = {};
    for (const option of context.options) {
      const selector = typeof option === 'string' ? option : option.selector;
      const message =
        (typeof option === 'string' ? undefined : option.message) ??
        `Using '${selector}' is not allowed.`;
      visitors[selector] = (node) => {
        context.report({ node, messageId: 'restrictedSyntax', data: { message } });
      };
    }
    return visitors;
  },
};

export default rule;
