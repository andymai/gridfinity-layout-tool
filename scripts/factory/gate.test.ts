import { spawnSync } from 'node:child_process';
import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';

const ROOT = join(import.meta.dirname, '../..');
const dirs: string[] = [];

afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

/** Runs the gate on the agent PR #9, whose head commit has no review for `minutes`. */
function gate(minutes: number, commentFails = false): string {
  const dir = mkdtempSync(join(tmpdir(), 'factory-gate-'));
  dirs.push(dir);
  const files = {
    log: '',
    pulls: JSON.stringify({
      number: 9,
      author: 'andymai',
      headRef: 'daiku/issue-5-1',
      headSha: 'a'.repeat(40),
      headRepo: 'o/r',
      labels: [],
    }),
    gate: JSON.stringify({
      id: 1,
      status: 'in_progress',
      conclusion: null,
      title: '',
      startedAt: new Date(Date.now() - minutes * 60_000).toISOString(),
    }),
    gh: `#!/bin/bash
cd '${dir}'
case "$*" in
  *"-X POST"*/comments*) echo "$*" >> log; exit ${commentFails ? 1 : 0} ;;
  *"-X "*|"workflow run"*) echo "$*" >> log ;;
  *"pulls?state=open"*) cat pulls ;;
  *check-runs\\?check_name=*) cat gate ;;
  *ci.yml/runs*) echo null ;;
  *"--jq .mergeable"*) echo true ;;
  *"--jq [.labels"*) echo '[]' ;;
esac
`,
  };
  for (const [name, text] of Object.entries(files)) writeFileSync(join(dir, name), text);
  chmodSync(join(dir, 'gh'), 0o755);
  const { status } = spawnSync(process.execPath, ['scripts/factory/gate.ts'], {
    cwd: ROOT,
    env: {
      PATH: `${dir}:${process.env.PATH}`,
      GITHUB_REPOSITORY: 'o/r',
      GITHUB_REPOSITORY_OWNER: 'andymai',
      FACTORY_ENABLED: 'true',
      FACTORY_BASE_REF: 'main',
    },
    encoding: 'utf8',
  });
  expect(status).toBe(commentFails ? 1 : 0);
  return readFileSync(join(dir, 'log'), 'utf8');
}

describe('a hand-off by the gate', () => {
  it.each([false, true])('starts the dispatcher, also when its comment fails: %s', (fails) => {
    const calls = gate(61, fails);
    expect(calls).toContain('issues/9/labels -f labels[]=factory:handoff');
    expect(calls).toContain('workflow run factory-dispatch.yml');
  });

  it('is the reason for that start: a PR that only waits does not start it', () => {
    const calls = gate(5);
    expect(calls).not.toContain('labels[]=');
    expect(calls).not.toContain('workflow run factory-dispatch.yml');
  });
});
