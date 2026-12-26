// @vitest-environment node
import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import profileConfig from '../../../../../vitest.profile.config';
import removeOlderSnapshot from './__kernel-tests__/geometrySnapshotSetup';

describe('removeOlderSnapshot', () => {
  let dir: string;
  let out: string;

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'geometry-snapshot-'));
    out = join(dir, 'branch-1.json');
    writeFileSync(out, '{}');
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    rmSync(dir, { recursive: true, force: true });
  });

  it('removes the file that GEOM_OUT names, if there is one', () => {
    vi.stubEnv('GEOM_OUT', out);
    removeOlderSnapshot();
    expect(existsSync(out)).toBe(false);
    expect(removeOlderSnapshot).not.toThrow();
  });

  it('does nothing without GEOM_OUT', () => {
    vi.stubEnv('GEOM_OUT', undefined);
    removeOlderSnapshot();
    expect(existsSync(out)).toBe(true);
  });

  // In a hook of the test file it would not run when that file fails to load.
  it('runs as the global setup of the profile config', () => {
    const setup = resolve(__dirname, '__kernel-tests__/geometrySnapshotSetup.ts');
    expect(resolve(String(profileConfig.test?.globalSetup))).toBe(setup);
  });
});
