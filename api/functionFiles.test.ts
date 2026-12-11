import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import vercelConfig from '../vercel.json';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const API = join(ROOT, 'api');

function tsFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return tsFiles(path);
    return entry.name.endsWith('.ts') ? [relative(ROOT, path).replaceAll('\\', '/')] : [];
  });
}

// Vercel builds a function for each of these files and serves it at its path.
// It skips a path with a segment that starts with `_` or `.`, and a `.d.ts`
// file. `.vercelignore` keeps the test files out of the deployment.
function builtAsFunction(file: string): boolean {
  if (file.includes('/_') || file.includes('/.')) return false;
  return !file.endsWith('.d.ts') && !file.endsWith('.test.ts');
}

describe('the files that Vercel builds as functions', () => {
  it('are all endpoints, so a helper module is never deployed as a URL', () => {
    const notEndpoints = tsFiles(API)
      .filter(builtAsFunction)
      .filter((file) => !/^export default\b/m.test(readFileSync(join(ROOT, file), 'utf8')));
    expect(notEndpoints).toEqual([]);
  });

  it('leave out the test files', () => {
    const ignored = readFileSync(join(ROOT, '.vercelignore'), 'utf8').split('\n');
    expect(ignored).toContain('api/**/*.test.ts');
  });
});

describe('the duration caps in vercel.json', () => {
  const functions: Record<string, { maxDuration?: number }> = vercelConfig.functions;
  const patterns = Object.keys(functions);

  // Vercel uses the first pattern that matches a file. A file with its own
  // entry gets no cap from the catch-all, and an entry after the catch-all
  // never applies.
  it('name single endpoints first and end with the catch-all', () => {
    expect(patterns.at(-1)).toBe('api/**/*.ts');
    const endpoints = tsFiles(API).filter(builtAsFunction);
    for (const pattern of patterns.slice(0, -1)) {
      expect(endpoints, pattern).toContain(pattern);
    }
  });

  // pnpm links each package folder in node_modules, and Vercel fails the whole
  // deploy when a function ships a file from a linked folder.
  it('ship no file from node_modules through includeFiles', () => {
    const configs: Record<string, { maxDuration?: number; includeFiles?: string }> =
      vercelConfig.functions;
    for (const [pattern, config] of Object.entries(configs)) {
      expect(config.includeFiles ?? '', pattern).not.toMatch(/(^|[{,])node_modules\//);
    }
  });

  it('give each pattern a limit, and the catch-all one minute or less', () => {
    for (const [pattern, config] of Object.entries(functions)) {
      expect(config.maxDuration, pattern).toBeGreaterThan(0);
    }
    expect(functions['api/**/*.ts']?.maxDuration).toBeLessThanOrEqual(60);
  });
});

const VALUE_IMPORT =
  /^\s*(?:import|export)\s+(?!type\b)(?:[^'";]*?\sfrom\s+)?['"](\.{1,2}\/[^'"]+)['"]/gm;
const DYNAMIC_IMPORT = /import\(\s*['"](\.{1,2}\/[^'"]+)['"]\s*\)/g;

/** The repository files that a file loads at run time, through relative imports. */
function loadedFrom(entry: string): Set<string> {
  const seen = new Set<string>();
  const visit = (file: string): void => {
    if (seen.has(file)) return;
    seen.add(file);
    const source = readFileSync(join(ROOT, file), 'utf8');
    const specs = [...source.matchAll(VALUE_IMPORT), ...source.matchAll(DYNAMIC_IMPORT)].map(
      (match) => match[1] ?? ''
    );
    for (const spec of specs) {
      const base = join(dirname(file), spec).replace(/\.js$/, '');
      const found = [`${base}.ts`, `${base}.js`, `${base}/index.ts`].find((path) =>
        existsSync(join(ROOT, path))
      );
      if (found !== undefined) visit(found.replaceAll('\\', '/'));
    }
  };
  visit(entry);
  return seen;
}

describe('the MCP functions', () => {
  it('make print file links without loading the print file bundle, which holds the kernel', () => {
    for (const entry of ['api/mcp.ts', 'api/mcp/account.ts']) {
      const loaded = loadedFrom(entry);
      expect(loaded.has('api/_lib/binFilesLink.ts'), entry).toBe(true);
      expect(
        [...loaded].filter((file) => file.startsWith('api/_lib/binFiles/')),
        entry
      ).toEqual([]);
    }
  });
});
