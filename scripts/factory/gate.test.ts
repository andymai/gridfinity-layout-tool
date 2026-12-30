import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';

const ROOT = join(import.meta.dirname, '../..');
const dirs: string[] = [];

afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

/** Runs the gate on the agent PR #9, whose head commit has no review for `minutes`. */
function gate(minutes: number, commentFails: boolean): string {
  const dir = mkdtempSync(join(tmpdir(), 'factory-gate-'));
  dirs.push(dir);
  const pull = { number: 9, author: 'andymai', headRef: 'daiku/issue-5-1', headRepo: 'o/r' };
  const run = { id: 1, startedAt: new Date(Date.now() - minutes * 60_000).toISOString() };
  const gh = `#!/bin/bash
cd '${dir}'
case "$*" in
  *"-X POST"*/comments*) echo "$*" >> log; exit ${commentFails ? 1 : 0} ;;
  *"-X "*|"workflow run"*) echo "$*" >> log ;;
  *"pulls?state=open"*) echo '${JSON.stringify({ ...pull, headSha: 'abc', labels: [] })}' ;;
  *check-runs\\?check_name=*) echo '${JSON.stringify(run)}' ;;
  *ci.yml/runs*) echo null ;;
  *"--jq .mergeable"*) echo true ;;
  *"--jq [.labels"*) echo '[]' ;;
esac
`;
  writeFileSync(join(dir, 'gh'), gh, { mode: 0o755 });
  const { status } = spawnSync(process.execPath, ['scripts/factory/gate.ts'], {
    cwd: ROOT,
    env: {
      PATH: `${dir}:${process.env.PATH}`,
      GITHUB_REPOSITORY: 'o/r',
      GITHUB_REPOSITORY_OWNER: 'andymai',
      FACTORY_ENABLED: 'true',
      FACTORY_BASE_REF: 'main',
    },
  });
  expect(status).toBe(commentFails ? 1 : 0);
  return readFileSync(join(dir, 'log'), 'utf8');
}

describe('the gate', () => {
  it.each([
    ['after a hand-off', 61, false, true],
    ['after a hand-off whose comment fails', 61, true, true],
    ['while a PR only waits', 5, false, false],
  ])('%s: starts the dispatcher only for a new label', (_, minutes, commentFails, starts) => {
    const calls = gate(minutes, commentFails);
    expect(calls.includes('issues/9/labels -f labels[]=factory:handoff')).toBe(starts);
    expect(calls.includes('workflow run factory-dispatch.yml')).toBe(starts);
  });
});
