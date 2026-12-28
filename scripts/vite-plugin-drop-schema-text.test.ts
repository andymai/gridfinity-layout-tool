import { globSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { parseSync } from 'vite';
import { describe, expect, it } from 'vitest';
import { dropSchemaText, dropsSchemaTextOf } from './vite-plugin-drop-schema-text';

const ID = '/app/src/agent/contract/example.ts';

describe('dropSchemaText', () => {
  it.each([
    [
      'a text with brackets',
      "const a = z.number().describe('Width (in units) [1-8] {x}');",
      'const a = z.number();',
    ],
    [
      'a schema in brackets',
      "const a = (z.string().optional()).describe('Name');",
      'const a = (z.string().optional());',
    ],
    [
      'a described field in a described object',
      "const a = z.object({ w: z.number().describe('Width') }).describe('A bin');",
      'const a = z.object({ w: z.number() });',
    ],
    [
      'the word describe( in a string',
      "const a = z.literal('.describe(x)').describe(\"Say '.describe('\");",
      "const a = z.literal('.describe(x)');",
    ],
    [
      'a text after other characters',
      "const a = z.literal('× — ü').describe('Größe');",
      "const a = z.literal('× — ü');",
    ],
    [
      'a text in a constant',
      'const a = z.enum(B).optional().describe(TEXT).nullable();',
      'const a = z.enum(B).optional().nullable();',
    ],
  ])('removes the call from %s', (_, code, expected) => {
    expect(dropSchemaText(ID, code)).toBe(expected);
  });

  it('keeps the number of lines', () => {
    const code = [
      'const a = z',
      '  .object({',
      '    w: z.number().describe(',
      "      'Width',",
      '    ),',
      '  })',
      "  .describe('A bin');",
      'export const b = 1;',
    ].join('\n');
    const out = dropSchemaText(ID, code);
    expect(out).not.toContain('describe');
    expect(out.split('\n')).toHaveLength(code.split('\n').length);
    expect(out.split('\n')[7]).toBe('export const b = 1;');
  });

  it('leaves a file with no call as it is', () => {
    const code = "const a = z.string(); // describe('x')";
    expect(dropSchemaText(ID, code)).toBe(code);
  });

  it.each([
    ['/app/src/agent/contract/designChanges.ts', true],
    ['/app/src/agent/contract/sub/x.ts', true],
    ['/app/src/shared/plan/planInput.ts', true],
    ['/app/src/core/cqrs/changeSet/schema.ts', false],
    ['/app/src/core/cqrs/changeSet/contract/x.ts', false],
    ['/app/src/agent/contract/edits.test.ts', false],
    ['/app/src/agent/chat.ts', false],
    ['/app/node_modules/x/src/agent/contract/a.ts', false],
  ])('reads %s: %s', (id, expected) => {
    expect(dropsSchemaTextOf(id)).toBe(expected);
  });

  it('takes each text out of the contract files', () => {
    const files = globSync('src/{agent/contract,shared/plan}/**/*.ts').filter(
      (file) => !/\.test\.ts$/.test(file)
    );
    const described = files.filter((file) => readFileSync(file, 'utf8').includes('.describe('));
    expect(described.length).toBeGreaterThan(25);
    for (const file of files) {
      const id = resolve(file);
      expect(dropsSchemaTextOf(id), file).toBe(true);
      const code = readFileSync(file, 'utf8');
      const out = dropSchemaText(id, code);
      expect(out, file).not.toContain('.describe(');
      expect(out.split('\n'), file).toHaveLength(code.split('\n').length);
      expect(parseSync(id, out).errors, file).toEqual([]);
    }
  });
});
