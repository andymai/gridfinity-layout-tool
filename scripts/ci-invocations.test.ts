import { existsSync, globSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const ROOT = join(import.meta.dirname, '..');

/**
 * `pnpm run <script> -- --flag` forwards the `--` literally. A shell gate that
 * treats an unrecognised argument as a filename then "checks" one nonexistent
 * path and exits 0, so the job stays green while asserting nothing.
 */
describe('CI command invocations', () => {
  const workflows = globSync(['.github/workflows/*.yml', '.github/actions/*/action.yml'], {
    cwd: ROOT,
  }).map((file) => readFileSync(join(ROOT, file), 'utf8'));

  it('never separates pnpm script args with `--`', () => {
    const offenders = workflows.flatMap((text) =>
      text.split('\n').filter((l) => /pnpm run [a-z:0-9_-]+ -- /.test(l))
    );
    expect(offenders).toEqual([]);
  });

  // Playwright runs the paths that it finds and stays silent about the others,
  // so a renamed spec would stop running with a green job.
  it('names only browser specs that exist', () => {
    const specs = workflows.flatMap((text) => text.match(/\be2e\/[\w/-]+\.spec\.ts\b/g) ?? []);
    expect(specs).toContain('e2e/drag-bins.spec.ts');
    expect(specs.filter((spec) => !existsSync(join(ROOT, spec)))).toEqual([]);
  });
});
