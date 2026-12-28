/**
 * The review of a risky pull request: the answer that the reviewer must give,
 * and the record of the findings that goes from one review to the next.
 */

import type { RiskArea } from './risk.core.ts';

/** What the reviewer must try in each area. The answer says what came of each one. */
export const TRIES: Readonly<Record<RiskArea, Readonly<Record<string, string>>>> = {
  savedData: {
    twoTabs: 'Two open tabs',
    lostConnection: 'A lost connection',
    refusedWrite: 'A write that the storage refuses',
    oldData: 'Old stored data',
    reload: 'A reload in the middle of a write',
  },
  ci: {
    checksStillRun: 'Each check that ran before still runs',
    stranger: 'A stranger cannot use the change',
  },
};

export interface NewFinding {
  readonly title: string;
  readonly file: string;
  readonly input: string;
  readonly result: string;
  readonly expected: string;
}

export interface Finding extends NewFinding {
  /** `R1`, `R2`, and so on. An ID never changes and never goes to another finding. */
  readonly id: string;
}

export type EarlierState = 'open' | 'fixed' | 'withdrawn';

export interface EarlierFinding {
  readonly id: string;
  readonly state: EarlierState;
  readonly why: string;
}

export interface ReviewAnswer {
  readonly tries: Readonly<Record<string, string>>;
  readonly earlier: readonly EarlierFinding[];
  readonly findings: readonly NewFinding[];
}

export type ParsedAnswer =
  | { readonly ok: true; readonly answer: ReviewAnswer }
  | { readonly ok: false; readonly reason: string };

const refuse = (reason: string): ParsedAnswer => ({ ok: false, reason });

const asRecord = (value: unknown): Record<string, unknown> | null =>
  typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;

/** A comment holds each field twice, and GitHub refuses one with more than 65,536 characters. */
const MAX_FIELD_BYTES = 600;
const MAX_CLOSED_TITLE_BYTES = 100;
const MAX_OPEN = 6;
/** Not less than MAX_OPEN: the highest ID must stay in the record, or a new finding gets it again. */
const MAX_CLOSED = 20;

/** Counts the bytes in the record, where JSON escapes each quote and backslash. */
function cut(value: string, max: number): string {
  const fits = (part: string): boolean => Buffer.byteLength(JSON.stringify(part)) <= max;
  if (fits(value)) return value;
  let end = max;
  while (!fits(value.slice(0, end))) end -= 1;
  return `${value.slice(0, end)}...`;
}

const text = (value: unknown): string | null => {
  if (typeof value !== 'string') return null;
  const line = value.replace(/\s+/g, ' ').trim();
  return line === '' ? null : cut(line, MAX_FIELD_BYTES);
};

/** Starts at the last opening fence, so an answer that was cut off cannot pass as an earlier draft. */
const lastJsonBlock = (message: string): string | null => {
  const start = [...message.matchAll(/^```json[ \t]*$/gm)].at(-1)?.index;
  if (start === undefined) return null;
  return /^.*\n([\s\S]*?)\n```[ \t]*$/m.exec(message.slice(start))?.[1] ?? null;
};

function parseFinding(value: unknown): NewFinding | null {
  const v = asRecord(value);
  const [title, file, input, result, expected] = [
    v?.title,
    v?.file,
    v?.input,
    v?.result,
    v?.expected,
  ].map(text);
  return title && file && input && result && expected
    ? { title, file, input, result, expected }
    : null;
}

const STATES: ReadonlySet<unknown> = new Set<EarlierState>(['open', 'fixed', 'withdrawn']);

function parseEarlier(value: unknown): EarlierFinding | null {
  const v = asRecord(value);
  const [id, why] = [text(v?.id), text(v?.why)];
  return id && why && STATES.has(v?.state) ? { id, why, state: v?.state as EarlierState } : null;
}

/**
 * An answer counts only when it is complete: a try that it leaves out, or an
 * open finding that it does not decide, could pass for a clean review.
 */
export function parseAnswer(
  message: string,
  areas: readonly RiskArea[],
  open: readonly Finding[]
): ParsedAnswer {
  const block = lastJsonBlock(message);
  if (block === null) return refuse('The answer has no JSON block.');
  let raw: Record<string, unknown> | null;
  try {
    raw = asRecord(JSON.parse(block));
  } catch {
    return refuse('The JSON block of the answer is not valid.');
  }
  const given = asRecord(raw?.tries);
  const tries: Record<string, string> = {};
  for (const key of areas.flatMap((area) => Object.keys(TRIES[area]))) {
    const outcome = text(given?.[key]);
    if (outcome === null) return refuse(`The answer does not say what came of the try ${key}.`);
    tries[key] = outcome;
  }
  if (!Array.isArray(raw?.findings)) return refuse('The answer has no list of findings.');
  const findings = raw.findings.map(parseFinding);
  if (findings.includes(null)) {
    return refuse('A finding has no title, file, input, result, or expected result.');
  }
  const earlier = (Array.isArray(raw.earlier) ? raw.earlier : []).map(parseEarlier);
  const lost = earlier.find((e) => e?.state === 'open' && !open.some((f) => f.id === e.id));
  if (lost)
    return refuse(`The answer keeps ${lost.id} open, but the last review does not have it.`);
  const undecided = open.filter((f) => earlier.filter((e) => e?.id === f.id).length !== 1);
  if (undecided.length > 0) {
    return refuse(`The answer does not decide once on ${undecided.map((f) => f.id).join(', ')}.`);
  }
  return {
    ok: true,
    answer: {
      tries,
      findings: findings.filter((f) => f !== null),
      earlier: earlier.filter(
        (e) => e !== null && open.some((f) => f.id === e.id)
      ) as EarlierFinding[],
    },
  };
}

export interface ClosedFinding {
  readonly id: string;
  readonly title: string;
  readonly state: Exclude<EarlierState, 'open'>;
}

export interface ReviewRecord {
  /** The commit that the review read. */
  readonly sha: string;
  /** When the review started. It did not see a reply that came later. */
  readonly startedAt: string;
  /** False when the review found more faults than the record holds. */
  readonly complete: boolean;
  readonly open: readonly Finding[];
  readonly closed: readonly ClosedFinding[];
}

const idNumber = (finding: { readonly id: string }): number => Number(finding.id.slice(1));

export function nextRecord(
  last: ReviewRecord | null,
  answer: ReviewAnswer,
  sha: string,
  startedAt: string
): ReviewRecord {
  const open = last?.open ?? [];
  const closed = last?.closed ?? [];
  const states = new Map(answer.earlier.map((e) => [e.id, e.state]));
  const kept = open.filter((f) => (states.get(f.id) ?? 'open') === 'open');
  const firstId = Math.max(0, ...[...open, ...closed].map(idNumber)) + 1;
  const added = answer.findings
    .slice(0, MAX_OPEN - kept.length)
    .map((f, i) => ({ id: `R${firstId + i}`, ...f }));
  return {
    sha,
    startedAt,
    complete: added.length === answer.findings.length,
    open: [...kept, ...added],
    closed: [
      ...closed,
      ...open.flatMap(({ id, title }) => {
        const state = states.get(id);
        return state === undefined || state === 'open'
          ? []
          : [{ id, title: cut(title, MAX_CLOSED_TITLE_BYTES), state }];
      }),
    ].slice(-MAX_CLOSED),
  };
}
