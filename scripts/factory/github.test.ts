import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { swapLabel } from './github.ts';

const calls = vi.hoisted((): string[][] => []);

vi.mock('node:child_process', () => ({
  execFileSync: (_command: string, args: readonly string[]): string => {
    calls.push([...args]);
    return '';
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
