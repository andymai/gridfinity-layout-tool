import { describe, expect, it } from 'vitest';
import { transformWithOxc } from 'vite';
import { BROWSER_TARGET } from './browserTarget';

async function transform(source: string): Promise<string> {
  const { code } = await transformWithOxc(source, 'input.js', { target: BROWSER_TARGET });
  return code.trim();
}

describe('BROWSER_TARGET', () => {
  it('rewrites a class static block, which Safari 15 cannot parse', async () => {
    const code = await transform('export class A { static { globalThis.ready = true; } }');

    expect(code).toContain('globalThis.ready = true');
    expect(code).not.toMatch(/static\s*\{/);
  });

  it('keeps logical assignment', async () => {
    expect(await transform('a ??= b;')).toBe('a ??= b;');
  });
});
