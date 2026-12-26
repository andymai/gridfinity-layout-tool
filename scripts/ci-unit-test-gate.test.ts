import { execFileSync } from 'node:child_process';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { load } from 'js-yaml';
import { describe, expect, it } from 'vitest';

interface Job {
  'runs-on'?: unknown;
  steps?: { env?: Record<string, string>; run?: string }[];
}

const WORKFLOWS = join(import.meta.dirname, '../.github/workflows');

function jobsOf(file: string): Record<string, Job> {
  const workflow = load(readFileSync(join(WORKFLOWS, file), 'utf8')) as {
    jobs: Record<string, Job>;
  };
  return workflow.jobs;
}

function job(name: string): Job {
  const found = jobsOf('ci.yml')[name];
  if (!found) throw new Error(`ci.yml has no ${name} job`);
  return found;
}

// This repository is public: a pull request from a fork can edit a workflow, and on
// a self-hosted runner its code would run on a real machine.
describe('the runners of the workflows', () => {
  const runners = readdirSync(WORKFLOWS)
    .filter((file) => /\.ya?ml$/.test(file))
    .flatMap((file) =>
      Object.entries(jobsOf(file)).flatMap(([name, { 'runs-on': runsOn }]) =>
        runsOn === undefined ? [] : [[`${file} ${name}`, runsOn] as const]
      )
    );

  it('finds the jobs', () => {
    expect(runners.length).toBeGreaterThan(10);
  });

  it.each(runners)('%s runs on a GitHub-hosted runner', (_, runsOn) => {
    expect(runsOn).toMatch(/^(ubuntu|macos|windows)-[\w.-]+$/);
  });
});

describe('Unit Tests Complete gate', () => {
  const script = job('test-gate').steps?.[0]?.run ?? '';

  const PR = {
    EVENT_NAME: 'pull_request',
    REF: 'refs/pull/1/merge',
    TEST_RESULT: 'success',
    GENERATORS_RESULT: 'success',
    INTEGRATION_RESULT: 'success',
    MERGE_RESULT: 'skipped',
    TRACE_RESULT: 'success',
  };
  const MAIN = {
    EVENT_NAME: 'push',
    REF: 'refs/heads/main',
    TEST_RESULT: 'success',
    GENERATORS_RESULT: 'skipped',
    INTEGRATION_RESULT: 'success',
    MERGE_RESULT: 'success',
    TRACE_RESULT: 'success',
  };

  function gate(env: Record<string, string>): boolean {
    try {
      execFileSync('bash', ['-e', '-c', script], {
        env: { PATH: process.env.PATH, ...env },
        stdio: 'ignore',
      });
      return true;
    } catch {
      return false;
    }
  }

  it('passes a PR when every shard passed', () => {
    expect(gate(PR)).toBe(true);
  });

  it.each(['failure', 'cancelled', 'skipped'])(
    'fails a PR when the generator shards end %s',
    (result) => {
      expect(gate({ ...PR, GENERATORS_RESULT: result })).toBe(false);
    }
  );

  it('passes main, where the full-suite shards run the generators', () => {
    expect(gate(MAIN)).toBe(true);
  });

  it('fails main when the PR-only generator shards ran', () => {
    expect(gate({ ...MAIN, GENERATORS_RESULT: 'success' })).toBe(false);
  });

  it.each(['failure', 'cancelled', 'skipped'])(
    'fails a PR and main when the trace service tests end %s',
    (result) => {
      expect(gate({ ...PR, TRACE_RESULT: result })).toBe(false);
      expect(gate({ ...MAIN, TRACE_RESULT: result })).toBe(false);
    }
  );
});
