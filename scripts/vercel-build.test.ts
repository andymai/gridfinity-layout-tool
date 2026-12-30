import { spawnSync } from 'node:child_process';
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

const SCRIPT = join(import.meta.dirname, 'vercel-build.sh');
const KEYS = { POSTHOG_API_KEY: 'phx_test', POSTHOG_PROJECT_ID: '7' };

let dir: string;

/** A `pnpm` that writes each call down, and builds one bundle with its map. */
const PNPM = `#!/bin/bash
echo "$* | key=$HOG_PERSONAL_API_KEY project=$HOG_PROJECT_ID host=$HOG_HOST" >> calls.log
if [ "$1" = "run" ]; then mkdir -p dist/assets && touch dist/assets/w.js dist/assets/w.js.map; fi
if [ "$1" = "exec" ]; then ls dist/assets >> calls.log; exit "\${UPLOAD_EXIT:-0}"; fi
`;

function build(env: Record<string, string>): { status: number | null; output: string } {
  const run = spawnSync('bash', [SCRIPT], {
    cwd: dir,
    env: { PATH: `${join(dir, 'bin')}:/usr/bin:/bin`, ...env },
    encoding: 'utf8',
  });
  return { status: run.status, output: run.stdout + run.stderr };
}

const calls = (): string[] => readFileSync(join(dir, 'calls.log'), 'utf8').trim().split('\n');

describe('vercel-build.sh', () => {
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'vercel-build-'));
    mkdirSync(join(dir, 'bin'));
    writeFileSync(join(dir, 'bin', 'pnpm'), PNPM);
    chmodSync(join(dir, 'bin', 'pnpm'), 0o755);
  });

  afterEach(() => {
    rmSync(dir, { recursive: true, force: true });
  });

  it('uploads the worker maps of a production deploy under its commit, then deletes them', () => {
    const { status } = build({
      ...KEYS,
      VERCEL_ENV: 'production',
      VERCEL_GIT_REPO_SLUG: 'layout-tool',
      VERCEL_GIT_COMMIT_SHA: 'abc123',
      POSTHOG_HOST: 'https://eu.posthog.com',
    });

    expect(status).toBe(0);
    expect(calls().slice(1)).toEqual([
      'exec hog error-tracking upload dist --kind js --release-name layout-tool --release-version abc123' +
        ' | key=phx_test project=7 host=https://eu.posthog.com',
      'w.js',
      'w.js.map',
    ]);
    expect(existsSync(join(dir, 'dist/assets/w.js'))).toBe(true);
    expect(existsSync(join(dir, 'dist/assets/w.js.map'))).toBe(false);
  });

  it('goes on when the upload fails, and still serves no map', () => {
    const { status, output } = build({ ...KEYS, VERCEL_ENV: 'production', UPLOAD_EXIT: '3' });

    expect(status).toBe(0);
    expect(output).toContain('Worker source map upload failed.');
    expect(existsSync(join(dir, 'dist/assets/w.js.map'))).toBe(false);
  });

  it.each([
    ['a preview', { ...KEYS, VERCEL_ENV: 'preview' }],
    ['a production deploy with no key', { POSTHOG_PROJECT_ID: '7', VERCEL_ENV: 'production' }],
    ['a production deploy with no project', { POSTHOG_API_KEY: 'k', VERCEL_ENV: 'production' }],
  ])('uploads nothing for %s, and still serves no map', (_name, env) => {
    const { status, output } = build(env);

    expect(status).toBe(0);
    expect(calls()).toHaveLength(1);
    expect(output).toContain('Skipping worker source map upload');
    expect(existsSync(join(dir, 'dist/assets/w.js.map'))).toBe(false);
  });
});
