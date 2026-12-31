import { describe, expect, it } from 'vitest';
import { parseArgs } from '../lib/args';

const grant = (...flags: string[]) => parseArgs(['grant', 'user-1', '--key=receipt-1', ...flags]);

describe('parseArgs', () => {
  it('reads days, an allowance in dollars, and the flags', () => {
    expect(grant('--days=30')).toEqual({
      help: false,
      command: 'grant',
      grant: {
        userId: 'user-1',
        key: 'receipt-1',
        days: 30,
        allowanceMicroUsd: 0,
        monthly: false,
        dryRun: false,
      },
    });
    expect(grant('--allowance=2.5', '--monthly', '--dry-run').grant).toMatchObject({
      days: 0,
      allowanceMicroUsd: 2_500_000,
      monthly: true,
      dryRun: true,
    });
    expect(grant('--days=7', '--allowance=0.01').grant).toMatchObject({
      days: 7,
      allowanceMicroUsd: 10_000,
    });
  });

  it('takes the Ko-fi transaction in the place of a key', () => {
    const { grant: read } = parseArgs([
      'grant',
      'user-1',
      '--kofi=00000000-1111-2222',
      '--days=30',
    ]);
    expect(read).toEqual({
      userId: 'user-1',
      kofi: '00000000-1111-2222',
      days: 30,
      allowanceMicroUsd: 0,
      monthly: false,
      dryRun: false,
    });
  });

  it('asks for help with no command or with the flag', () => {
    expect(parseArgs([])).toEqual({ help: true, command: '' });
    expect(parseArgs(['grant', '--help']).help).toBe(true);
  });

  it.each([
    ['no account', ['grant', '--key=k', '--days=7'], 'account id'],
    ['two accounts', ['grant', 'a', 'b', '--key=k', '--days=7'], 'one account id'],
    ['no key', ['grant', 'a', '--days=7'], '--key=<a name for this grant> or --kofi'],
    ['a key that is no plain word', ['grant', 'a', '--key=a b', '--days=7'], '--key'],
    ['a key that is too long', ['grant', 'a', `--key=${'k'.repeat(65)}`, '--days=7'], '--key'],
    ['nothing to give', ['grant', 'a', '--key=k'], '--days or --allowance'],
    ['days that are no whole number', ['grant', 'a', '--key=k', '--days=1.5'], '--days'],
    ['no days', ['grant', 'a', '--key=k', '--days=0'], '--days'],
    ['too many days', ['grant', 'a', '--key=k', '--days=367'], '--days'],
    ['an allowance that is no amount', ['grant', 'a', '--key=k', '--allowance=1e3'], '--allowance'],
    ['an allowance with a sign', ['grant', 'a', '--key=k', '--allowance=-1'], '--allowance'],
    ['an allowance of nothing', ['grant', 'a', '--key=k', '--allowance=0'], '--allowance'],
    ['more than an account holds', ['grant', 'a', '--key=k', '--allowance=25.01'], '--allowance'],
    ['monthly with no allowance', ['grant', 'a', '--key=k', '--days=7', '--monthly'], '--monthly'],
    ['a key and a transaction', ['grant', 'a', '--key=k', '--kofi=t', '--days=7'], 'not both'],
    ['a transaction that is no plain word', ['grant', 'a', '--kofi=a b', '--days=7'], '--kofi'],
    [
      'days and an allowance for one transaction',
      ['grant', 'a', '--kofi=t', '--days=7', '--allowance=1'],
      'one of --days and --allowance',
    ],
    ['a flag that is not known', ['grant', 'a', '--key=k', '--days=7', '--force'], 'Unknown flag'],
    ['a command that is not known', ['give', 'a', '--key=k', '--days=7'], 'Unknown command'],
  ])('refuses %s', (_name, argv, message) => {
    expect(() => parseArgs(argv)).toThrow(message);
  });
});
