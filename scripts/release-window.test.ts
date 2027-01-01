import { execFileSync } from 'node:child_process';
import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { WAIT_MINUTES } from './factory/wake.core.ts';

const SCRIPT = join(import.meta.dirname, 'release-window.sh');

const at = (iso: string): number => Math.floor(Date.parse(iso) / 1000);

function gate(nowIso: string, releases: string[]): string {
  return execFileSync('bash', [SCRIPT], {
    env: {
      PATH: process.env.PATH,
      NOW: String(at(nowIso)),
      RELEASE_EPOCHS: releases.map((iso) => String(at(iso))).join('\n'),
    },
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'ignore'],
  }).trim();
}

describe('release-window.sh', () => {
  it.each([
    ['the first run in the morning window', '2026-11-17T05:23:00Z', ['2026-11-16T23:30:00Z']],
    [
      'a late run that still lands in the morning window',
      '2026-11-17T07:59:00Z',
      ['2026-11-17T00:10:00Z'],
    ],
    ['the evening window', '2026-11-17T23:23:00Z', ['2026-11-17T05:30:00Z']],
    [
      'the hour after midnight, before any release in that window',
      '2026-11-18T00:23:00Z',
      ['2026-11-17T22:59:00Z'],
    ],
    [
      'a new UTC date after two releases the day before',
      '2026-11-18T00:23:00Z',
      ['2026-11-17T00:23:00Z', '2026-11-17T05:23:00Z'],
    ],
    ['a repository that has never released', '2026-11-17T06:23:00Z', []],
  ])('releases for %s', (_label, now, releases) => {
    expect(gate(now, releases)).toBe('go=true');
  });

  it.each([
    [
      'a second run in a window that already released',
      '2026-11-17T06:23:00Z',
      ['2026-11-17T05:30:00Z'],
    ],
    [
      'the hour after midnight, when the window released at 23:00',
      '2026-11-18T00:23:00Z',
      ['2026-11-17T23:30:00Z'],
    ],
    [
      'a third release on one UTC date',
      '2026-11-17T23:23:00Z',
      ['2026-11-17T00:23:00Z', '2026-11-17T05:23:00Z'],
    ],
    ['the activity peak', '2026-11-17T18:23:00Z', ['2026-11-17T05:30:00Z']],
    ['the hour after the morning window', '2026-11-17T08:23:00Z', ['2026-11-16T23:30:00Z']],
    [
      'the late morning, with no release yet that day',
      '2026-11-17T09:23:00Z',
      ['2026-11-16T23:30:00Z'],
    ],
    ['the hour before the evening window', '2026-11-17T22:59:00Z', ['2026-11-17T05:30:00Z']],
  ])('holds for %s', (_label, now, releases) => {
    expect(gate(now, releases)).toBe('go=false');
  });
});

describe('release-window.sh GitHub lookup', () => {
  let dir = '';

  afterEach(() => {
    if (dir) rmSync(dir, { recursive: true, force: true });
  });

  function lookup(nowIso: string, releases: string[]): { out: string; args: string } {
    dir = mkdtempSync(join(tmpdir(), 'release-window-'));
    const argsFile = join(dir, 'args');
    const epochs = releases.map((iso) => String(at(iso))).join(' ');
    writeFileSync(
      join(dir, 'gh'),
      `#!/usr/bin/env bash\necho "$@" > "${argsFile}"\nprintf '%s\\n' ${epochs}\n`
    );
    chmodSync(join(dir, 'gh'), 0o755);

    const out = execFileSync('bash', [SCRIPT], {
      env: {
        PATH: `${dir}:${process.env.PATH ?? ''}`,
        NOW: String(at(nowIso)),
        GITHUB_REPOSITORY: 'owner/repo',
      },
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    }).trim();
    return { out, args: readFileSync(argsFile, 'utf8') };
  }

  it.each([
    [
      'UTC midnight, when the window starts later that day',
      '2026-11-17T23:23:00Z',
      ['2026-11-17T00:23:00Z', '2026-11-17T05:23:00Z'],
      '2026-11-17T00:00:00Z',
    ],
    [
      'the window start, when the window began the day before',
      '2026-11-18T00:23:00Z',
      ['2026-11-17T23:30:00Z'],
      '2026-11-17T23:00:00Z',
    ],
  ])('reads every page since %s, and holds', (_label, now, releases, since) => {
    const { out, args } = lookup(now, releases);

    expect(out).toBe('go=false');
    expect(args).toContain('--paginate');
    expect(args).toContain(`since=${since}`);
  });
});

describe('release-window.sh release count', () => {
  const SCHEDULED = 'Release-Trigger: schedule';
  let dir = '';

  afterEach(() => {
    if (dir) rmSync(dir, { recursive: true, force: true });
  });

  /** Runs the script's own jq filter over commits, as `gh api --jq` does. */
  function gateFor(nowIso: string, commits: Array<{ date: string; message: string }>): string {
    dir = mkdtempSync(join(tmpdir(), 'release-window-'));
    writeFileSync(
      join(dir, 'commits.json'),
      JSON.stringify(
        commits.map(({ date, message }) => ({ commit: { message, committer: { date } } }))
      )
    );
    writeFileSync(
      join(dir, 'gh'),
      `#!/usr/bin/env bash\nwhile [ "$1" != --jq ]; do shift; done\njq -r "$2" "${join(dir, 'commits.json')}"\n`
    );
    chmodSync(join(dir, 'gh'), 0o755);
    return execFileSync('bash', [SCRIPT], {
      env: {
        PATH: `${dir}:${process.env.PATH ?? ''}`,
        NOW: String(at(nowIso)),
        GITHUB_REPOSITORY: 'owner/repo',
      },
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    }).trim();
  }

  const release = (date: string, body = ''): { date: string; message: string } => ({
    date,
    message: `chore(main): release gridfinity-layout-tool 4.0.0 (#1)${body && `\n\n${body}`}`,
  });

  it('does not count manual releases, on the date or in the window', () => {
    expect(
      gateFor('2026-11-17T23:40:00Z', [
        release('2026-11-17T00:23:00Z'),
        release('2026-11-17T05:23:00Z', 'Release-Trigger: manual'),
        release('2026-11-17T23:10:00Z', 'Release-Trigger: manual'),
      ])
    ).toBe('go=true');
  });

  it('counts scheduled releases on the date', () => {
    expect(
      gateFor('2026-11-17T23:40:00Z', [
        release('2026-11-17T00:23:00Z', SCHEDULED),
        release('2026-11-17T05:23:00Z', SCHEDULED),
      ])
    ).toBe('go=false');
  });

  it('counts a scheduled release in the window', () => {
    expect(gateFor('2026-11-17T06:23:00Z', [release('2026-11-17T05:30:00Z', SCHEDULED)])).toBe(
      'go=false'
    );
  });

  it('does not count another commit that names the trailer', () => {
    expect(
      gateFor('2026-11-17T06:23:00Z', [
        { date: '2026-11-17T05:30:00Z', message: `fix: a gate\n\n${SCHEDULED}` },
      ])
    ).toBe('go=true');
  });

  it('counts a trailer that other trailers follow', () => {
    expect(
      gateFor('2026-11-17T06:23:00Z', [
        release('2026-11-17T05:30:00Z', `${SCHEDULED}\nCo-authored-by: A <a@example.com>`),
      ])
    ).toBe('go=false');
  });

  it('does not count a line that only starts like the trailer', () => {
    expect(
      gateFor('2026-11-17T06:23:00Z', [release('2026-11-17T05:30:00Z', `${SCHEDULED}-later`)])
    ).toBe('go=true');
  });

  it('reads the trailer that release.yml writes', () => {
    const workflow = readFileSync(
      join(import.meta.dirname, '../.github/workflows/release.yml'),
      'utf8'
    );
    expect(workflow).toContain('--body "Release-Trigger: $TRIGGER"');
    expect(workflow).toContain(
      "TRIGGER: ${{ github.event_name == 'workflow_dispatch' && !inputs.gate && 'manual' || 'schedule' }}"
    );
  });
});

describe('release-window.sh next', () => {
  const plan = (nowIso: string): { next: string; wait: number } => {
    const out = execFileSync('bash', [SCRIPT, 'next'], {
      env: { PATH: process.env.PATH, NOW: String(at(nowIso)) },
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    });
    const [, next = '', wait = ''] = /^next=(\S+)\nwait=(\d+)\n$/.exec(out) ?? [];
    return { next, wait: Number(wait) };
  };
  const next = (nowIso: string): string => plan(nowIso).next;

  it.each([
    ['the hour before the morning window', '2026-11-17T04:50:00Z', '2026-11-17T05:20:00Z'],
    ['the hour before the evening window', '2026-11-17T22:59:00Z', '2026-11-17T23:19:00Z'],
    ['3 hours before the evening window', '2026-11-17T20:25:00Z', '2026-11-17T23:25:00Z'],
  ])('starts a run in the first hour of the next window from %s', (_label, now, expected) => {
    expect(next(now)).toBe(expected);
  });

  it('starts a run before a window that no timer reaches, and that run sets the next timer', () => {
    expect(next('2026-11-18T00:30:00Z')).toBe('2026-11-18T04:30:00Z');
    expect(next('2026-11-18T04:30:00Z')).toBe('2026-11-18T05:00:00Z');
  });

  it('gives the minutes of a timer that exists', () => {
    for (let minute = 0; minute < 24 * 60; minute += 37) {
      const now = Date.UTC(2026, 10, 17, 0, minute);
      const { next: start, wait } = plan(new Date(now).toISOString());
      expect(WAIT_MINUTES).toContain(wait);
      expect(Date.parse(start)).toBe(now + wait * 60_000);
    }
  });

  it.each([
    ['a morning window that began this hour', '2026-11-17T05:10:00Z', '2026-11-17T10:10:00Z'],
    ['the activity peak', '2026-11-17T18:10:00Z', '2026-11-17T23:10:00Z'],
    ['the evening window', '2026-11-17T23:10:00Z', '2026-11-18T04:10:00Z'],
  ])('waits at most 5 hours from %s', (_label, now, expected) => {
    expect(next(now)).toBe(expected);
  });

  it('reaches both windows of each day in a chain of timers, from any hour', () => {
    for (let start = 0; start < 24; start++) {
      let now = Date.UTC(2026, 10, 17, start, 41) / 1000;
      const hours = new Set<string>();
      for (let step = 0; step < 16; step++) {
        const following = at(next(new Date(now * 1000).toISOString()));
        expect(following - now).toBeGreaterThan(0);
        expect(following - now).toBeLessThanOrEqual(5 * 3600);
        now = following;
        const hour = new Date(now * 1000).getUTCHours();
        if (hour >= 5 && hour < 8) hours.add(`morning ${new Date(now * 1000).getUTCDate()}`);
        if (hour === 23 || hour === 0)
          hours.add(`evening ${new Date((now - 3600) * 1000).getUTCDate()}`);
      }
      expect(hours).toContain('morning 18');
      expect(hours).toContain('evening 18');
      expect(hours).toContain('morning 19');
    }
  }, 60_000);
});
