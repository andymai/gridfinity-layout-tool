import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { FactoryConfig } from './queue.core.ts';
import { duplicateOf } from './intake.core.ts';
import {
  countRounds,
  createPull,
  findAgentPulls,
  listIssues,
  mainFailingChecks,
  scheduleWake,
  searchAgentPulls,
  swapLabel,
} from './github.ts';

const calls = vi.hoisted((): string[][] => []);
const tokens = vi.hoisted((): (string | undefined)[] => []);
const reply = vi.hoisted(() => vi.fn((_args: readonly string[]): string => ''));

vi.mock('node:child_process', () => ({
  execFileSync: (
    _command: string,
    args: readonly string[],
    options: { env?: NodeJS.ProcessEnv }
  ): string => {
    calls.push([...args]);
    tokens.push((options.env ?? process.env).GH_TOKEN);
    return reply(args);
  },
}));

describe('swapLabel', () => {
  beforeEach(() => {
    calls.length = 0;
    vi.stubEnv('GITHUB_REPOSITORY', 'owner/repo');
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('adds the new label before it removes the old one', () => {
    swapLabel(7, 'factory:fix', 'factory:fixing');

    expect(calls).toEqual([
      ['api', '-X', 'POST', 'repos/owner/repo/issues/7/labels', '-f', 'labels[]=factory:fixing'],
      ['api', '-X', 'DELETE', 'repos/owner/repo/issues/7/labels/factory%3Afix'],
    ]);
  });
});

describe('countRounds', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    reply.mockReset();
  });

  it('leaves out a round that ended in a wait or left no result', () => {
    vi.stubEnv('GITHUB_REPOSITORY', 'owner/repo');
    reply.mockImplementation((args) => {
      const asks = (label: string): boolean => args.some((arg) => arg.includes(label));
      const hours = asks('factory:waiting')
        ? ['12']
        : asks('factory:restarted')
          ? ['16']
          : ['11', '13', '15', '17'];
      return hours.map((hour) => JSON.stringify(`2026-12-27T${hour}:00:00Z`)).join('\n');
    });
    expect(countRounds(7, 'factory:fixing')).toBe(2);
  });
});

describe('createPull', () => {
  const pull = { title: 'fix: a thing', head: 'daiku/issue-1-2', base: 'main', body: 'Closes #1' };

  beforeEach(() => {
    calls.length = 0;
    tokens.length = 0;
    vi.stubEnv('GITHUB_REPOSITORY', 'owner/repo');
    vi.stubEnv('GH_TOKEN', 'app-token');
    reply.mockReturnValue(JSON.stringify({ number: 9, node_id: 'PR_9' }));
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    reply.mockReset();
  });

  it('opens the PR as the owner of FACTORY_PR_TOKEN', () => {
    vi.stubEnv('FACTORY_PR_TOKEN', 'github_pat_person');
    expect(createPull(pull)).toEqual({ number: 9, node_id: 'PR_9' });
    expect(tokens).toEqual(['github_pat_person']);
    expect(calls).toEqual([
      [
        ...['api', '-X', 'POST', 'repos/owner/repo/pulls'],
        ...['-f', 'title=fix: a thing', '-f', 'head=daiku/issue-1-2'],
        ...['-f', 'base=main', '-f', 'body=Closes #1'],
      ],
    ]);
  });

  it.each([undefined, '', 'ghp_classic', 'gho_login'])(
    'opens it as the App when the token is %j',
    (token) => {
      vi.stubEnv('FACTORY_PR_TOKEN', token);
      createPull(pull);
      expect(tokens).toEqual(['app-token']);
    }
  );

  it('opens it as the App when the token fails, so the work is not lost', () => {
    vi.stubEnv('FACTORY_PR_TOKEN', 'github_pat_expired');
    reply.mockImplementationOnce(() => {
      throw new Error('HTTP 401');
    });
    expect(createPull(pull).number).toBe(9);
    expect(tokens).toEqual(['github_pat_expired', 'app-token']);
  });
});

describe('listIssues', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    reply.mockReset();
  });

  it('gives each error report the code lines that find its duplicate', () => {
    vi.stubEnv('GITHUB_REPOSITORY', 'owner/repo');
    const filed = (number: number, caller: string): string =>
      JSON.stringify({
        number,
        title: 'TypeError: Load failed',
        body: `\`\`\`\nLoad failed\n\`\`\`\n\n\`\`\`\n  File "report.ts", line: 56, in: report\n  File "${caller}", line: 9, in: t\n\`\`\`\n\n[View in PostHog](https://us.posthog.com/project/1/error-tracking/fingerprint/${String(number).repeat(16)}?timestamp=x)`,
        user: { login: 'posthog[bot]' },
        assignees: [],
        labels: [],
        created_at: '2026-12-26T18:08:21Z',
        state: 'open',
      });
    reply.mockReturnValue(
      [filed(3, 'sync.ts'), filed(2, 'share.ts'), filed(1, 'sync.ts')].join('\n')
    );

    const open = listIssues({ bot: 'daiku-kun[bot]' } as FactoryConfig);

    expect(open.map((issue) => duplicateOf(issue, open))).toEqual([1, null, null]);
  });
});

describe('searchAgentPulls', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    reply.mockReset();
  });

  it('finds the PRs that the gate treats as agent PRs', () => {
    vi.stubEnv('GITHUB_REPOSITORY', 'owner/repo');
    const found = [
      { number: 1, headRef: 'daiku/issue-5-99', fork: false, changedLines: 140 },
      { number: 2, headRef: 'daiku/issue-5-99', fork: true, changedLines: 10 },
      { number: 3, headRef: 'daiku/issue-notes', fork: false, changedLines: 10 },
    ];
    reply.mockReturnValue(found.map((pr) => JSON.stringify(pr)).join('\n'));

    expect(findAgentPulls('is:merged')).toEqual([{ number: 1, changedLines: 140 }]);
    expect(searchAgentPulls('is:merged')).toEqual([1]);
    expect(calls.at(-1)).toContain('q=repo:owner/repo is:pr head:daiku/issue- is:merged');
  });
});

describe('mainFailingChecks', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    reply.mockReset();
  });

  it('finds the last result behind 30 runs that newer pushes replaced', () => {
    vi.stubEnv('GITHUB_REPOSITORY', 'owner/repo');
    vi.stubEnv('FACTORY_BASE_REF', 'main');
    const conclusions = [...Array<string>(30).fill('cancelled'), 'failure'];
    reply.mockImplementation((args) => {
      const path = args.find((arg) => arg.startsWith('repos/')) ?? '';
      if (path.includes('/jobs?')) return JSON.stringify({ name: 'Build', conclusion: 'failure' });
      const perPage = Number(/per_page=(\d+)/.exec(path)?.[1]);
      const index = conclusions.slice(0, perPage).indexOf('failure');
      return index === -1 ? 'null' : String(index);
    });

    expect(mainFailingChecks(['Build', 'Quality'])).toEqual(['Build']);
  });
});

describe('scheduleWake', () => {
  const NOW = new Date('2026-12-30T10:00:00Z');
  const started = (): string[][] => calls.filter(([command]) => command === 'workflow');

  beforeEach(() => {
    calls.length = 0;
    vi.stubEnv('GITHUB_REPOSITORY', 'owner/repo');
    vi.useFakeTimers({ now: NOW });
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllEnvs();
    reply.mockReset();
  });

  it('starts a timer with the time and the length of its wait', () => {
    scheduleWake('factory-gate.yml', NOW.getTime() + 18 * 60_000);
    expect(started()).toEqual([
      [
        ...['workflow', 'run', 'factory-timer.yml', '-f', 'workflow=factory-gate.yml'],
        ...['-f', 'at=2026-12-30T10:20:00Z', '-f', 'wait=20'],
      ],
    ]);
  });

  it('counts a timer that waits in its environment', () => {
    reply.mockImplementation((args) =>
      args.some((arg) => arg.includes('status=waiting'))
        ? JSON.stringify({ id: 1, title: 'Wake factory-gate.yml at 2026-12-30T10:20:00Z' })
        : ''
    );
    scheduleWake('factory-gate.yml', NOW.getTime() + 18 * 60_000);
    expect(started()).toEqual([]);
  });
});
