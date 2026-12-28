import { parseSync, Visitor } from 'vite';
import type { Plugin } from 'vite';

const SCHEMA_FILES = /\/src\/(?:agent\/contract|shared\/plan)\/(?:[^/]+\/)*[^/]+(?<!\.test)\.ts$/;

export function dropsSchemaTextOf(id: string): boolean {
  return SCHEMA_FILES.test(id) && !id.includes('/node_modules/');
}

export function dropSchemaText(id: string, code: string): string {
  const calls: Array<[number, number]> = [];
  new Visitor({
    CallExpression(node) {
      const callee = node.callee;
      if (
        callee.type === 'MemberExpression' &&
        !callee.computed &&
        !callee.optional &&
        callee.property.type === 'Identifier' &&
        callee.property.name === 'describe'
      ) {
        calls.push([callee.object.end, node.end]);
      }
    },
  }).visit(parseSync(id, code).program);

  calls.sort((a, b) => a[0] - b[0]);
  let out = '';
  let last = 0;
  for (const [start, end] of calls) {
    if (start < last) continue;
    out += code.slice(last, start) + code.slice(start, end).replace(/[^\r\n]/g, '');
    last = end;
  }
  return out + code.slice(last);
}

export function dropSchemaTextFromPage(): Plugin {
  return {
    name: 'drop-schema-text',
    apply: 'build',
    enforce: 'pre',
    transform: {
      filter: { id: SCHEMA_FILES, code: '.describe(' },
      handler(code, id) {
        if (!dropsSchemaTextOf(id)) return null;
        return { code: dropSchemaText(id, code), map: null };
      },
    },
  };
}
