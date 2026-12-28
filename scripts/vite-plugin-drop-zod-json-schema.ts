import type { Plugin } from 'vite';

const ZOD_SCHEMAS = /\/node_modules\/zod\/v4\/classic\/schemas\.js$/;
const MAKERS =
  'import { createStandardJSONSchemaMethod, createToJSONSchemaMethod } from "../core/to-json-schema.js";';
const NO_MAKERS =
  'const createToJSONSchemaMethod = () => () => { throw new Error("The page has no JSON Schema output"); }, createStandardJSONSchemaMethod = createToJSONSchemaMethod;';
const PROCESSOR = /^ *inst\._zod\.processJSONSchema = [^\n]+;$/gm;

/** Removes the JSON Schema output from the text of zod's `classic/schemas.js`. */
export function dropZodJsonSchema(code: string): string {
  const known = code.includes(MAKERS) && code.search(PROCESSOR) >= 0;
  const out = code.replace(MAKERS, NO_MAKERS).replace(PROCESSOR, '');
  if (!known || out.includes('to-json-schema.js') || out.includes('processJSONSchema')) {
    throw new Error('zod changed how a schema makes a JSON Schema: update dropZodJsonSchema');
  }
  return out;
}

/**
 * Each zod schema can write itself as a JSON Schema, and that code cannot shake out
 * because each schema class names it. Only the server makes a JSON Schema (from its
 * own bundle), so the page leaves the code out.
 */
export function dropZodJsonSchemaFromPage(): Plugin {
  return {
    name: 'drop-zod-json-schema',
    apply: 'build',
    transform: {
      filter: { id: ZOD_SCHEMAS },
      handler: (code) => ({ code: dropZodJsonSchema(code), map: null }),
    },
  };
}
