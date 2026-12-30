import { describe, expect, it } from 'vitest';
import { LABEL, type FactoryConfig, type IssueSummary } from './queue.core.ts';
import {
  APPROVAL_POLL_MS,
  HELD_POLL_MS,
  MAX_WAIT_MS,
  MIN_WAIT_MS,
  dispatchWakeAt,
  parseTimer,
  planWake,
  timerAt,
  type DispatchWakeInput,
} from './wake.core.ts';

const config: FactoryConfig = {
  maintainers: ['andymai'],
  bot: 'daiku-kun[bot]',
  dailyCap: 25,
  maxWorkers: 1,
  graceMinutes: 10,
  staleMinutes: 15,
  fixRounds: 2,
  conflictRounds: 2,
  intakeDailyCap: 10,
};

const NOW = new Date('2026-12-10T12:00:00Z');
const MIN = 60_000;
const minutesAgo = (m: number): string => new Date(NOW.getTime() - m * MIN).toISOString();

function issue(overrides: Partial<IssueSummary> = {}): IssueSummary {
  return {
    number: 1,
    author: 'andymai',
    labels: [],
    assignees: [],
    createdAt: minutesAgo(60),
    state: 'open',
    isPullRequest: false,
    intakeSource: null,
    errorFingerprint: null,
    errorPlace: null,
    dependsOn: [],
    ...overrides,
  };
}

function input(overrides: Partial<DispatchWakeInput> = {}): DispatchWakeInput {
  return {
    now: NOW,
    issues: [],
    heldSince: new Map(),
    waitingSince: [],
    unnamedRunReleases: [],
    oldPullStops: false,
    workerCapReached: false,
    intakeCapReached: false,
    ...overrides,
  };
}

describe('timer run-names', () => {
  it('reads back the time that it writes, in whole seconds', () => {
    const at = timerAt(new Date('2026-12-10T12:34:56.789Z'));
    expect(at).toBe('2026-12-10T12:34:56Z');
    expect(parseTimer(7, `Wake factory-gate.yml at ${at}`)).toEqual({
      id: 7,
      workflow: 'factory-gate.yml',
      at: Date.parse(at),
    });
  });

  it('ignores a run-name in any other form', () => {
    expect(parseTimer(7, 'Factory timer')).toBeNull();
    expect(parseTimer(7, 'Wake factory-gate.yml at 2026-12-10T12:34:56.000Z')).toBeNull();
  });
});

describe('planWake', () => {
  const at = (m: number): number => NOW.getTime() + m * MIN;

  it('starts a timer when none waits, and does nothing without a deadline', () => {
    expect(planWake([], 'factory-gate.yml', at(15), NOW)).toEqual({
      kind: 'start',
      at: new Date(at(15)),
      wait: 15,
      cancel: [],
    });
    expect(planWake([], 'factory-gate.yml', null, NOW)).toEqual({ kind: 'keep' });
  });

  it('keeps a sooner timer, and replaces a later one', () => {
    const timers = [
      { id: 1, workflow: 'factory-gate.yml', at: at(10) },
      { id: 2, workflow: 'factory-dispatch.yml', at: at(300) },
    ];
    expect(planWake(timers, 'factory-gate.yml', at(15), NOW)).toEqual({ kind: 'keep' });
    expect(planWake(timers, 'factory-dispatch.yml', at(15), NOW)).toEqual({
      kind: 'start',
      at: new Date(at(15)),
      wait: 15,
      cancel: [2],
    });
  });

  it('does not count the timer that started this run', () => {
    const fired = [{ id: 3, workflow: 'factory-dispatch.yml', at: at(-1) }];
    expect(planWake(fired, 'factory-dispatch.yml', at(30), NOW)).toEqual({
      kind: 'start',
      at: new Date(at(30)),
      wait: 30,
      cancel: [],
    });
  });

  it.each([
    [11, 15],
    [16, 20],
    [21, 20],
    [55, 30],
    [57, 60],
    [299, 300],
  ])('for a deadline in %i minutes, takes the timer of %i minutes', (left, wait) => {
    expect(planWake([], 'factory-gate.yml', at(left), NOW)).toMatchObject({
      at: new Date(at(wait)),
      wait,
    });
  });

  it('keeps a timer that ends no later than a new one can', () => {
    const timers = [{ id: 4, workflow: 'factory-gate.yml', at: at(14) }];
    expect(planWake(timers, 'factory-gate.yml', at(11), NOW)).toEqual({ kind: 'keep' });
  });

  it('waits at least a little for a past deadline, and at most as long as the longest timer', () => {
    expect(planWake([], 'factory-gate.yml', at(-30), NOW)).toMatchObject({
      at: new Date(NOW.getTime() + MIN_WAIT_MS),
    });
    expect(planWake([], 'factory-gate.yml', at(24 * 60), NOW)).toMatchObject({
      at: new Date(NOW.getTime() + MAX_WAIT_MS),
    });
  });
});

describe('dispatchWakeAt', () => {
  it('has no deadline when nothing waits for a time', () => {
    expect(
      dispatchWakeAt(input({ issues: [issue({ labels: [LABEL.queued] })] }), config)
    ).toBeNull();
  });

  it('wakes when a run that names no task stops holding the queue', () => {
    const unnamedRunReleases = [NOW.getTime() + 9 * MIN];
    expect(dispatchWakeAt(input({ unnamedRunReleases }), config)).toBe(NOW.getTime() + 9 * MIN);
  });

  it('wakes when an outside report leaves its grace period, or on the next UTC day at the cap', () => {
    const report = issue({ author: 'reporter', createdAt: minutesAgo(4) });
    expect(dispatchWakeAt(input({ issues: [report] }), config)).toBe(NOW.getTime() + 6 * MIN);
    expect(dispatchWakeAt(input({ issues: [report], intakeCapReached: true }), config)).toBe(
      Date.parse('2026-12-11T00:00:00Z')
    );
    const old = issue({ author: 'reporter', createdAt: minutesAgo(40) });
    expect(dispatchWakeAt(input({ issues: [old] }), config)).toBeNull();
  });

  it('looks for a 👍 on a new intake task, and stops after a day', () => {
    const task = (age: number): IssueSummary =>
      issue({
        author: 'daiku-kun[bot]',
        labels: [LABEL.proposed],
        intakeSource: 9,
        createdAt: minutesAgo(age),
      });
    expect(dispatchWakeAt(input({ issues: [task(60)] }), config)).toBe(
      NOW.getTime() + APPROVAL_POLL_MS
    );
    expect(dispatchWakeAt(input({ issues: [task(25 * 60)] }), config)).toBeNull();
  });

  it('wakes when a held label goes stale, and keeps looking while a stale label stays', () => {
    const fresh = new Map([[1, minutesAgo(5)]]);
    expect(dispatchWakeAt(input({ heldSince: fresh }), config)).toBe(NOW.getTime() + 10 * MIN);
    const stale = new Map([[2, minutesAgo(90)]]);
    expect(dispatchWakeAt(input({ heldSince: stale }), config)).toBe(NOW.getTime() + HELD_POLL_MS);
  });

  it('wakes when the first wait ends, also when that time is past', () => {
    const waitingSince = [minutesAgo(10), minutesAgo(45)];
    expect(dispatchWakeAt(input({ waitingSince }), config)).toBe(NOW.getTime() + 15 * MIN);
    expect(dispatchWakeAt(input({ waitingSince: [minutesAgo(70)] }), config)).toBe(
      NOW.getTime() - 10 * MIN
    );
  });

  it('looks again while an old PR stops a queued ticket', () => {
    expect(dispatchWakeAt(input({ oldPullStops: true }), config)).toBe(
      NOW.getTime() + HELD_POLL_MS
    );
  });

  it('waits for the next UTC day when the worker cap stops queued work', () => {
    const queued = issue({ labels: [LABEL.queued] });
    expect(dispatchWakeAt(input({ issues: [queued], workerCapReached: true }), config)).toBe(
      Date.parse('2026-12-11T00:00:00Z')
    );
  });
});
