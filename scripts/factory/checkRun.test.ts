import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { upsertCheck } from './checkRun.ts';

const HEAD = 'a'.repeat(40);
const github = vi.hoisted(() => ({ calls: [] as string[], refuses: false }));

vi.mock('node:child_process', () => ({
  execFileSync: (_command: string, args: readonly string[]): string => {
    const call = args.join(' ');
    github.calls.push(call);
    if (github.refuses && call.includes('PATCH')) throw new Error('HTTP 404');
    return '';
  },
}));

const latest = { id: 5, status: 'in_progress', conclusion: null, title: 't' };
const upsert = (conclusion: 'success' | null, title: string, shown = {}): string[] => {
  github.calls = [];
  upsertCheck('Factory gate', HEAD, { ...latest, ...shown }, { conclusion, title, summary: 's' });
  return github.calls;
};

describe('upsertCheck', () => {
  beforeEach(() => {
    vi.stubEnv('GITHUB_REPOSITORY', 'owner/repo');
    vi.spyOn(process.stdout, 'write').mockReturnValue(true);
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
    github.refuses = false;
  });

  it('writes only when GitHub shows something else', () => {
    expect(upsert(null, 't')).toEqual([]);
    expect(upsert(null, 'new')).toEqual([
      'api -X PATCH repos/owner/repo/check-runs/5 -f status=in_progress -f output[title]=new -f output[summary]=s',
    ]);
    expect(upsert('success', 't')).toEqual([
      expect.stringContaining('check-runs/5 -f status=completed -f conclusion=success'),
    ]);
    const failed = { status: 'completed', conclusion: 'failure' };
    expect(upsert('success', 't', failed)).toHaveLength(1);
    expect(upsert('success', 't', { ...failed, conclusion: 'success' })).toEqual([]);
  });

  it('adds a new check when GitHub refuses the update', () => {
    github.refuses = true;
    expect(upsert('success', 't')).toEqual([
      expect.stringContaining('-X PATCH'),
      expect.stringContaining(
        `-X POST repos/owner/repo/check-runs -f name=Factory gate -f head_sha=${HEAD}`
      ),
    ]);
  });
});
