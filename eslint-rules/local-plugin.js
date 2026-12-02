import noInitTimeImportedCall from './no-init-time-imported-call.js';
import restrictedSyntax from './restricted-syntax.js';

export default {
  meta: { name: 'local' },
  rules: {
    'no-init-time-imported-call': noInitTimeImportedCall,
    'restricted-syntax': restrictedSyntax,
  },
};
