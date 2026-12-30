/**
 * GitHub starts few of this repo's cron runs, so the factory keeps its own
 * deadlines: when a dispatch or gate run ends with work that waits for a time,
 * it starts factory-timer.yml, which waits until then and starts the run again.
 */

import { awaitsApproval, shouldTriage } from './intake.core.ts';
import {
  LABEL,
  RETRY_AFTER_MS,
  startOfUtcDay,
  type FactoryConfig,
  type IssueSummary,
} from './queue.core.ts';

export const TIMER_WORKFLOW = 'factory-timer.yml';
export const DISPATCH_WORKFLOW = 'factory-dispatch.yml';
export const GATE_WORKFLOW = 'factory-gate.yml';

/**
 * Each value has a GitHub environment `timer-<minutes>`. Its wait timer holds the
 * job before the job gets a runner, so a timer takes no runner from CI.
 */
export const WAIT_MINUTES = [5, 10, 15, 20, 30, 60, 120, 180, 240, 300] as const;
export type WaitMinutes = (typeof WAIT_MINUTES)[number];

export const MAX_WAIT_MS = 300 * 60_000;
/** A deadline that is past still gets a wait, so a run cannot restart itself in a loop. */
export const MIN_WAIT_MS = 5 * 60_000;
/** A timer ends less than this after its deadline, or before it. After an early end, the run sets the next timer. */
const LATE_MS = 5 * 60_000;
/** A reaction starts no workflow, so the dispatcher looks for a 👍 on a new task this often. */
export const APPROVAL_POLL_MS = 30 * 60_000;
export const APPROVAL_POLL_FOR_MS = 24 * 60 * 60_000;
/** A held label past its stale time can outlive a run that ends with no event, so the dispatcher looks again. */
export const HELD_POLL_MS = 30 * 60_000;

export interface Timer {
  readonly id: number;
  readonly workflow: string;
  readonly at: number;
}

/** The `at` input of factory-timer.yml, which accepts whole seconds in UTC only. */
export const timerAt = (at: Date): string => `${at.toISOString().slice(0, 19)}Z`;

const TITLE = /^Wake (factory-[a-z]+\.yml) at (\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z)$/;

export function parseTimer(id: number, title: string): Timer | null {
  const match = TITLE.exec(title);
  return match === null ? null : { id, workflow: match[1], at: Date.parse(match[2]) };
}

export type WakePlan =
  | { readonly kind: 'keep' }
  | {
      readonly kind: 'start';
      readonly at: Date;
      readonly wait: WaitMinutes;
      readonly cancel: readonly number[];
    };

/** One timer for each workflow: the soonest one. A later timer only starts an extra sweep. */
export function planWake(
  timers: readonly Timer[],
  workflow: string,
  wantAt: number | null,
  now: Date
): WakePlan {
  if (wantAt === null) return { kind: 'keep' };
  const left = Math.min(Math.max(wantAt - now.getTime(), MIN_WAIT_MS), MAX_WAIT_MS);
  const wait = WAIT_MINUTES.findLast((m) => m * 60_000 < left + LATE_MS) ?? WAIT_MINUTES[0];
  const at = now.getTime() + wait * 60_000;
  // A timer whose time is past is the one that started this run, or it starts one now.
  const mine = timers.filter((t) => t.workflow === workflow && t.at > now.getTime());
  if (mine.some((t) => t.at <= at + 60_000)) return { kind: 'keep' };
  return {
    kind: 'start',
    at: new Date(Math.ceil(at / 1000) * 1000),
    wait,
    cancel: mine.map((t) => t.id),
  };
}

export interface DispatchWakeInput {
  readonly now: Date;
  /** Every open issue. */
  readonly issues: readonly IssueSummary[];
  /** When each issue that holds a running, fixing, or triaging label got it. */
  readonly heldSince: ReadonlyMap<number, string>;
  /** When each issue and PR that waits for a usage limit got its label. */
  readonly waitingSince: readonly string[];
  /** When each worker run that names no task next frees the queue or its slot. */
  readonly unnamedRunReleases: readonly number[];
  /** An old PR stops a queued ticket. Main can start to fail, or an event can be lost, so the dispatcher looks again. */
  readonly oldPullStops: boolean;
  readonly workerCapReached: boolean;
  readonly intakeCapReached: boolean;
}

/**
 * The next time that the dispatcher has work that no event starts. A label or
 * a comment starts the dispatcher by itself, so this covers only the clocks:
 * the intake grace, a stale label, an unnamed run, a wait, a daily cap, a 👍 on a new task,
 * and an old PR that stops new tickets.
 */
export function dispatchWakeAt(input: DispatchWakeInput, config: FactoryConfig): number | null {
  const now = input.now.getTime();
  const nextDay = startOfUtcDay(input.now).getTime() + 24 * 60 * 60_000;
  const times: number[] = [];
  for (const issue of input.issues) {
    const created = Date.parse(issue.createdAt);
    const triageAt = created + config.graceMinutes * 60_000;
    if (shouldTriage(issue, new Date(Math.max(now, triageAt)), config)) {
      if (input.intakeCapReached) times.push(nextDay);
      else if (triageAt > now) times.push(triageAt);
    }
    if (awaitsApproval(issue) && now - created < APPROVAL_POLL_FOR_MS) {
      times.push(now + APPROVAL_POLL_MS);
    }
    if (input.workerCapReached && [LABEL.queued, LABEL.fix].some((l) => issue.labels.includes(l))) {
      times.push(nextDay);
    }
  }
  for (const since of input.heldSince.values()) {
    const staleAt = Date.parse(since) + config.staleMinutes * 60_000;
    times.push(staleAt > now ? staleAt : now + HELD_POLL_MS);
  }
  times.push(...input.waitingSince.map((since) => Date.parse(since) + RETRY_AFTER_MS));
  times.push(...input.unnamedRunReleases);
  if (input.oldPullStops) times.push(now + HELD_POLL_MS);
  return times.length === 0 ? null : Math.min(...times);
}
