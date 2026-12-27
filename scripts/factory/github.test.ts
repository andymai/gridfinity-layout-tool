import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mainFailingChecks, swapLabel } from './github.ts';

const calls = vi.hoisted((): string[][] => []);
const reply = vi.hoisted(() => vi.fn((_args: readonly string[]): string => ''));

vi.mock('node:child_process', () => ({
  execFileSync: (_command: string, args: readonly string[]): string => {
    calls.push([...args]);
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
