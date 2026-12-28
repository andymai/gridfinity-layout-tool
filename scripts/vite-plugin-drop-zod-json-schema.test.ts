import { globSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { dropZodJsonSchema } from './vite-plugin-drop-zod-json-schema';

const zod = dirname(createRequire(import.meta.url).resolve('zod/package.json'));
const schemas = readFileSync(join(zod, 'v4/classic/schemas.js'), 'utf8');

describe('dropZodJsonSchema', () => {
  it('takes the JSON Schema output out of the installed zod, and keeps the lines', () => {
    const out = dropZodJsonSchema(schemas);
    expect(schemas).toContain('processors.stringProcessor');
    expect(out).not.toMatch(/processors\.\w+Processor/);
    expect(out).toContain('processors.aggregateChecks');
    expect(out.split('\n')).toHaveLength(schemas.split('\n').length);
  });

  it.each([
    ['another import path', schemas.replace('../core/to-json-schema.js', '../core/json-schema.js')],
    ['one more import of the output', `${schemas}\nimport x from "../core/to-json-schema.js";`],
    ['no processors', schemas.replaceAll('processJSONSchema', 'writeJSONSchema')],
    ['a processor in another form', `${schemas}\nconst { processJSONSchema } = inst._zod;`],
  ])('fails on a zod with %s', (_, code) => {
    expect(code).not.toBe(schemas);
    expect(() => dropZodJsonSchema(code)).toThrow('update dropZodJsonSchema');
  });

  it('has no reader in the page', () => {
    const readers = globSync('src/**/*.{ts,tsx}')
      .filter((file) => !/\.test\.tsx?$/.test(file))
      .filter((file) => /toJSONSchema|~standard/.test(readFileSync(file, 'utf8')));
    expect(readers).toEqual([]);
  });
});
