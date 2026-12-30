import { describe, expect, it } from 'vitest';
import { engineIssue } from '@/shared/generation/engineIssue';

describe('engineIssue', () => {
  it.each([
    ['unloaded', false, 'loading'],
    ['loading', false, 'loading'],
    ['ready', false, 'stopped'],
    ['error', false, 'failed'],
    ['unsupported', false, 'unsupported'],
    ['ready', true, null],
    ['loading', true, null],
  ] as const)('reads %s with engineReady %s as %s', (status, ready, issue) => {
    expect(engineIssue(status, ready)).toBe(issue);
  });
});
