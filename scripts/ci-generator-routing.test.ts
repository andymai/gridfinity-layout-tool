import { execFileSync } from 'node:child_process';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { load } from 'js-yaml';
import { describe, expect, it } from 'vitest';

interface Job {
  if?: string;
  strategy?: { matrix?: { include?: unknown[] } };
  steps?: { env?: Record<string, string>; run?: string }[];
}

const WORKFLOWS = join(import.meta.dirname, '../.github/workflows');
const ci = load(readFileSync(join(WORKFLOWS, 'ci.yml'), 'utf8')) as { jobs: Record<string, Job> };

function job(name: string): Job {
  const found = ci.jobs[name];
  if (!found) throw new Error(`ci.yml has no ${name} job`);
  return found;
}

describe('generator routing in ci.yml', () => {
  it('keeps gflt-ci in ci.yml, the only workflow the route counts', () => {
    const users = readdirSync(WORKFLOWS).filter((f) =>
      readFileSync(join(WORKFLOWS, f), 'utf8').includes('gflt-ci')
    );
    expect(users).toEqual(['ci.yml']);
  });

  it('tells the route how many self-hosted shards a run needs', () => {
    const shards = job('route').steps?.find((s) => s.env?.SELF_HOSTED_SHARDS)?.env
      ?.SELF_HOSTED_SHARDS;
    expect(Number(shards)).toBe(job('test-selfhosted').strategy?.matrix?.include?.length);
  });

  it('keeps fork pull requests off the self-hosted runners', () => {
    expect(job('test-selfhosted').if).toContain(
      'github.event.pull_request.head.repo.full_name == github.repository'
    );
  });
});

describe('Unit Tests Complete gate', () => {
  const script = job('test-gate').steps?.[0]?.run ?? '';

  const PR = {
    EVENT_NAME: 'pull_request',
    REF: 'refs/pull/1/merge',
    ROUTE_RESULT: 'success',
    TEST_RESULT: 'success',
    INTEGRATION_RESULT: 'success',
    MERGE_RESULT: 'skipped',
    TRACE_RESULT: 'success',
  };
  const MAIN = {
    EVENT_NAME: 'push',
    REF: 'refs/heads/main',
    ROUTE_RESULT: 'skipped',
    ROUTE_TARGET: '',
    TEST_RESULT: 'success',
    INTEGRATION_RESULT: 'success',
    MERGE_RESULT: 'success',
    SELFHOSTED_RESULT: 'skipped',
    CLOUD_GENERATORS_RESULT: 'skipped',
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

  it.each([
    [
      'the mini ran the shards',
      { ROUTE_TARGET: 'self', SELFHOSTED_RESULT: 'success', CLOUD_GENERATORS_RESULT: 'skipped' },
    ],
    [
      'the cloud ran the shards',
      { ROUTE_TARGET: 'cloud', SELFHOSTED_RESULT: 'skipped', CLOUD_GENERATORS_RESULT: 'success' },
    ],
  ])('passes a PR when %s', (_, results) => {
    expect(gate({ ...PR, ...results })).toBe(true);
  });

  it.each([
    [
      'the mini failed',
      { ROUTE_TARGET: 'self', SELFHOSTED_RESULT: 'failure', CLOUD_GENERATORS_RESULT: 'skipped' },
    ],
    [
      'the cloud failed',
      { ROUTE_TARGET: 'cloud', SELFHOSTED_RESULT: 'skipped', CLOUD_GENERATORS_RESULT: 'failure' },
    ],
    [
      'the mini was picked and nothing ran',
      { ROUTE_TARGET: 'self', SELFHOSTED_RESULT: 'skipped', CLOUD_GENERATORS_RESULT: 'skipped' },
    ],
    [
      'the cloud was picked and nothing ran',
      { ROUTE_TARGET: 'cloud', SELFHOSTED_RESULT: 'skipped', CLOUD_GENERATORS_RESULT: 'skipped' },
    ],
    [
      'the pool that was not picked ran',
      { ROUTE_TARGET: 'self', SELFHOSTED_RESULT: 'success', CLOUD_GENERATORS_RESULT: 'success' },
    ],
    [
      'the route failed',
      {
        ROUTE_RESULT: 'failure',
        ROUTE_TARGET: '',
        SELFHOSTED_RESULT: 'skipped',
        CLOUD_GENERATORS_RESULT: 'skipped',
      },
    ],
    [
      'the route gave no pool',
      { ROUTE_TARGET: '', SELFHOSTED_RESULT: 'skipped', CLOUD_GENERATORS_RESULT: 'skipped' },
    ],
  ])('fails a PR when %s', (_, results) => {
    expect(gate({ ...PR, ...results })).toBe(false);
  });

  it('passes main, where the full-suite shards run the generators', () => {
    expect(gate(MAIN)).toBe(true);
  });

  it('fails main when a PR-only generator pool ran', () => {
    expect(gate({ ...MAIN, CLOUD_GENERATORS_RESULT: 'success' })).toBe(false);
  });

  it.each(['failure', 'cancelled', 'skipped'])(
    'fails a PR and main when the trace service tests end %s',
    (result) => {
      const routed = {
        ROUTE_TARGET: 'self',
        SELFHOSTED_RESULT: 'success',
        CLOUD_GENERATORS_RESULT: 'skipped',
      };
      expect(gate({ ...PR, ...routed, TRACE_RESULT: result })).toBe(false);
      expect(gate({ ...MAIN, TRACE_RESULT: result })).toBe(false);
    }
  );
});
