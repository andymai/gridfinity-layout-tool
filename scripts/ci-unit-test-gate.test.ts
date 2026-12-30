import { execFileSync } from 'node:child_process';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { load } from 'js-yaml';
import { describe, expect, it } from 'vitest';

interface Job {
  'runs-on'?: unknown;
  uses?: string;
  needs?: string[];
  with?: Record<string, unknown>;
  steps?: {
    id?: string;
    env?: Record<string, string>;
    run?: string;
    uses?: string;
    with?: unknown;
    'continue-on-error'?: boolean;
  }[];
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
// a self-hosted runner its code would run on a real machine. A runner can have any
// label, also one like `ubuntu-mini`, so the check names the labels it knows.
const HOSTED_LABELS: readonly unknown[] = ['ubuntu-latest'];
// The jobs of a called workflow name their own runner. Read that before you add one.
const CALLED_WORKFLOWS =
  /^google\/osv-scanner-action\/\.github\/workflows\/[\w-]+\.yml@[0-9a-f]{40}$/;

function isHosted({ 'runs-on': runsOn, uses, with: inputs = {} }: Job): boolean {
  if (uses === undefined) return HOSTED_LABELS.includes(runsOn);
  return CALLED_WORKFLOWS.test(uses) && !Object.keys(inputs).some((key) => /run/i.test(key));
}

describe('the runners of the workflows', () => {
  const jobs = readdirSync(WORKFLOWS)
    .filter((file) => /\.ya?ml$/.test(file))
    .flatMap((file) =>
      Object.entries(jobsOf(file)).map(([name, found]) => [`${file} ${name}`, found] as const)
    );

  it('finds the jobs', () => {
    expect(jobs.length).toBeGreaterThan(10);
  });

  it.each(jobs)('%s runs on a GitHub-hosted runner', (_, found) => {
    expect(isHosted(found)).toBe(true);
  });

  const osv = `google/osv-scanner-action/.github/workflows/osv-scanner-reusable.yml@${'a'.repeat(40)}`;

  it.each<[string, Job]>([
    ['a self-hosted label', { 'runs-on': ['self-hosted', 'mini'] }],
    ['a custom label that looks hosted', { 'runs-on': 'ubuntu-mini' }],
    ['a label from a variable', { 'runs-on': '${{ vars.RUNNER }}' }],
    ['no label', {}],
    ['a workflow of another owner', { uses: 'someone/ci/.github/workflows/build.yml@main' }],
    ['a called workflow that is not pinned', { uses: osv.replace(/@.*/, '@main') }],
    ['a runner passed to a called workflow', { uses: osv, with: { 'runs-on': 'mini' } }],
  ])('refuses %s', (_, found) => {
    expect(isHosted(found)).toBe(false);
  });
});

describe('the concurrency of ci.yml', () => {
  const { concurrency } = load(readFileSync(join(WORKFLOWS, 'ci.yml'), 'utf8')) as {
    concurrency: Record<string, unknown>;
  };

  it('puts the runs of one PR in one group, and the runs of main in one group', () => {
    expect(concurrency.group).toBe('${{ github.workflow }}-${{ github.ref }}');
  });

  it('cancels a run in progress for a pull request, and not for main', () => {
    expect(concurrency['cancel-in-progress']).toBe("${{ github.event_name == 'pull_request' }}");
  });
});

describe('a checkout with a very slow or silent download', () => {
  it.each(['ci.yml', 'codeql.yml', 'projections.yml', 'user-docs.yml'])(
    'gets stopped by git in %s, so that the action tries again',
    (file) => {
      const { env } = load(readFileSync(join(WORKFLOWS, file), 'utf8')) as { env?: unknown };
      expect(env).toMatchObject({
        GIT_HTTP_LOW_SPEED_LIMIT: 1_000_000,
        GIT_HTTP_LOW_SPEED_TIME: 30,
      });
    }
  );

  it('has a second step in user-docs.yml, where git checkout also downloads', () => {
    const [first, second] = jobsOf('user-docs.yml')['feature-docs']?.steps ?? [];
    expect(first).toMatchObject({ id: 'checkout', 'continue-on-error': true });
    expect(second).toEqual({
      if: "steps.checkout.outcome == 'failure'",
      uses: first?.uses,
      with: first?.with,
    });
  });
});

describe('Quality', () => {
  const steps = job('quality').steps ?? [];
  const checks = steps.filter((step) => step['continue-on-error'] === true);

  it('refuses a new entry in the docs backlog for each type of PR', () => {
    const step = checks.find(({ run }) => run?.includes('check:user-docs:backlog'));
    expect(step?.run).toBe('pnpm run check:user-docs:backlog --base=HEAD^');
    expect(step).not.toHaveProperty('if');
  });

  it('reads the outcome of each check that can fail without an end to the job', () => {
    const verdict = steps.at(-1)?.run ?? '';
    expect(checks.length).toBeGreaterThan(5);
    for (const { id } of checks) expect(verdict).toContain(`steps.${id}.outcome`);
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
  };
  const MAIN = {
    EVENT_NAME: 'push',
    REF: 'refs/heads/main',
    TEST_RESULT: 'success',
    GENERATORS_RESULT: 'skipped',
    INTEGRATION_RESULT: 'success',
    MERGE_RESULT: 'success',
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
    'fails a PR and main when the integration and trace service tests end %s',
    (result) => {
      expect(gate({ ...PR, INTEGRATION_RESULT: result })).toBe(false);
      expect(gate({ ...MAIN, INTEGRATION_RESULT: result })).toBe(false);
    }
  );

  it('waits for the job that runs the trace service tests', () => {
    expect(job('test-gate').needs).toContain('integration');
    const runs = job('integration').steps?.map((step) => step.run ?? '') ?? [];
    expect(runs.filter((run) => run.includes('pytest'))).toHaveLength(1);
  });
});
