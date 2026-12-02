/** ESLint's core `no-restricted-syntax`, which oxlint does not implement. */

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
      const { selector, message = `Using '${selector}' is not allowed.` } =
        typeof option === 'string' ? { selector: option } : option;
      visitors[selector] = (node) => {
        context.report({ node, messageId: 'restrictedSyntax', data: { message } });
      };
    }
    return visitors;
  },
};

export default rule;
