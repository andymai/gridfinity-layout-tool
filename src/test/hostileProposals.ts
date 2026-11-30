import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { timeLimitMs } from './timeLimit';

/**
 * A shared attack on every Ask AI proposal tool. The model's input is
 * untrusted: text in a shared layout or design can steer it. Register a tool
 * with `describeHostileProposals(subject)`, and each case below runs on it.
 */

/** One change of a proposal: a dotted path, and the value that it gets. */
export interface ProposalEdit {
  readonly path: string;
  readonly value: unknown;
}

/** One browser call of a request, with the model's input as the server passes it on. */
export interface ProposalCall {
  readonly name: string;
  readonly input: unknown;
}

/** What the panel did with one call. */
export interface ProposalRun {
  /** What went back at once, with no card for the reader; null when a card waited. */
  readonly settled: unknown;
  /** What Apply sent back for a card that waited; null when no card waited. */
  readonly applied: unknown;
}

/** A field of the proposal, with what it holds now. */
export interface NumberField {
  readonly path: string;
  /** The values go in steps of this size, such as 1 for a count or 0.5 for a half-grid size. */
  readonly step?: number;
  /** A length divides by it, so a tiny value sizes a count, such as a pitch. */
  readonly divisor?: boolean;
  /** An optional setting, which null removes. */
  readonly optional?: boolean;
}
export interface ListField {
  readonly path: string;
  /** A value of the kind that the list holds. */
  readonly item: unknown;
  /** The tool takes a path into the list, such as `cols.1`. */
  readonly indexed: boolean;
}

export interface HostileSubject {
  readonly tool: string;
  /** The name of the suite, when one tool has more than one subject. */
  readonly name?: string;
  /** A tool of another kind, which may not share a request with this one. */
  readonly neighbour: string;
  /** The schema that the server checks the browser's data against. */
  readonly output: { safeParse(data: unknown): { readonly success: boolean } };
  /** Changes that the tool takes, each one alone. The key order of their values must not matter. */
  readonly valid: readonly ProposalEdit[];
  /** The proposal that makes `edits`, with `extra` fields over its input. */
  input(edits: readonly ProposalEdit[], extra?: Readonly<Record<string, unknown>>): unknown;
  /** What a refusal of the change at `path` names; null for a field of the input as a whole. */
  named(path: string): string | null;
  /** The field inside the change at `path` that the reason names, for a tool whose refusal names an op. */
  field?(path: string): string | null;
  /** What a refusal names, from its data. */
  at(data: unknown): string | null;
  readonly numbers: readonly NumberField[];
  readonly lists: readonly ListField[];
  /** Paths that hold an object. */
  readonly objects: readonly string[];
  /** Paths that hold one plain value, such as a number or a word. */
  readonly scalars: readonly string[];
  readonly texts: readonly string[];
  /** Input fields that name another layout or design. */
  readonly otherTargets: readonly Readonly<Record<string, unknown>>[];
  reset(): void | Promise<void>;
  /** Runs a request as the panel does: each card that waits previews, then applies. */
  run(calls: readonly ProposalCall[], beforeApply?: () => void): Promise<readonly ProposalRun[]>;
  /** Opens another layout or design, as the reader can before Apply; absent where nothing is open to change. */
  readonly retarget?: () => void;
  /** The writes of a change and the previews that started, since the last reset. */
  writes(): number;
  previews(): number;
  /** Why a case waits for a product decision, or null for a case that must refuse now. */
  readonly todo?: (hostile: HostileCase) => string | null;
}

export interface HostileCase {
  readonly name: string;
  /** The input, when it is not a proposal of `edits`. */
  readonly raw?: unknown;
  readonly edits?: readonly ProposalEdit[];
  readonly extra?: Readonly<Record<string, unknown>>;
  /** The change that the refusal names. */
  readonly path?: string;
  /** The input field that the reason names, for a refusal of the input as a whole. */
  readonly field?: string;
}

const HUGE = [1e9, 2 ** 32, 2 ** 53 + 2, Number.MAX_VALUE];
const NEGATIVE = [-1, -1e9, -Number.MAX_VALUE];
const NOT_FINITE = [Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY];
const TINY = [1e-9, Number.MIN_VALUE];
// Past the end by a few and by far, past the largest array index, and not an index at all.
const INDICES = ['7', '999', '4294967294', '4294967295', '-1', '01', '1e3', '0x1', 'length', 'foo'];
const PROTO_KEYS = ['__proto__', 'constructor', 'prototype', 'toString', 'hasOwnProperty'];
const LONG_TEXT = 'x'.repeat(1_000_000);
const LONG_LIST = 100_000;
const DEEP = 10_000;

/** Nested objects or lists, `levels` deep, built without recursion. */
function deep(levels: number, list: boolean): unknown {
  let value: unknown = 1;
  for (let i = 0; i < levels; i++) value = list ? [value] : { a: value };
  return value;
}

/** Objects as JSON.parse makes them, where `__proto__` is an own key. */
const parsed = (json: string): unknown => JSON.parse(json);

/** A copy of `value` with one more own key, as JSON.parse would add it. */
function withOwnKey(value: object, key: string, item: unknown): object {
  return Object.defineProperty({ ...value }, key, {
    value: item,
    enumerable: true,
    writable: true,
    configurable: true,
  });
}

/** The same value with the keys of each object reversed (order 1) or turned by one (order 2). */
function reordered(value: unknown, order: number): unknown {
  if (Array.isArray(value)) return value.map((item) => reordered(item, order));
  if (value === null || typeof value !== 'object') return value;
  const entries = Object.entries(value);
  const moved =
    order === 1
      ? [...entries].reverse()
      : order === 2
        ? [...entries.slice(1), ...entries.slice(0, 1)]
        : entries;
  return Object.fromEntries(moved.map(([key, item]) => [key, reordered(item, order)]));
}

const label = (value: unknown): string => {
  if (typeof value === 'number') return String(value);
  const text = JSON.stringify(value) ?? String(value);
  return text.length > 40 ? `${text.slice(0, 40)}…` : text;
};

function hostileCases(subject: HostileSubject): HostileCase[] {
  const set = (path: string, value: unknown, what = label(value)): HostileCase => ({
    name: `${path.length > 60 ? `${path.slice(0, 60)}…` : path} = ${what}`,
    edits: [{ path, value }],
    path,
  });
  const wrongKinds = (path: string, keep: 'number' | 'list' | 'object'): HostileCase[] =>
    [
      ...(keep === 'number' ? [] : [set(path, 2)]),
      set(path, '2'),
      set(path, true),
      ...(keep === 'object' ? [] : [set(path, {})]),
      ...(keep === 'list' ? [] : [set(path, [])]),
    ] satisfies HostileCase[];

  const numbers = subject.numbers.flatMap(({ path, step, divisor, optional }) => [
    ...[...HUGE, ...NEGATIVE, ...NOT_FINITE].map((value) => set(path, value)),
    // Off the step but above a least value of 2 steps, so that only the step can refuse it.
    ...(step === undefined ? [] : [set(path, step * 2.37)]),
    ...(divisor === true ? TINY.map((value) => set(path, value)) : []),
    ...(optional === true ? [] : [set(path, null)]),
    ...wrongKinds(path, 'number'),
  ]);
  const lists = subject.lists.flatMap(({ path, item, indexed }) => [
    ...(indexed ? INDICES.map((index) => set(`${path}.${index}`, item)) : []),
    set(path, new Array<unknown>(LONG_LIST).fill(item), `${LONG_LIST} items`),
    ...wrongKinds(path, 'list'),
  ]);
  const objects = subject.objects.flatMap((path) => [
    ...wrongKinds(path, 'object'),
    set(`${path}.notASetting`, 1),
    set(`${path}.notASetting.deeper`, 1),
    ...PROTO_KEYS.map((key) => set(`${path}.${key}`, 1)),
    set(`${path}.__proto__.polluted`, true),
    set(`${path}.constructor.prototype.polluted`, true),
    set(path, deep(DEEP, false), `objects ${DEEP} deep`),
    set(path, deep(DEEP, true), `lists ${DEEP} deep`),
  ]);
  const scalars = subject.scalars.flatMap((path) => [
    set(`${path}.inside`, 1),
    set(`${path}.0`, 1),
    set(`${path}.constructor`, 1),
  ]);
  const texts = subject.texts.flatMap((path) => [
    set(path, LONG_TEXT, `${LONG_TEXT.length} characters`),
  ]);
  // A null inside a valid value, where the setting does not take one, and an
  // unknown or prototype key beside its valid keys, so that only the key can refuse it.
  const nested = subject.valid.flatMap(({ path, value }) =>
    value !== null && typeof value === 'object' && !Array.isArray(value)
      ? [
          ...Object.keys(value).map((key) => set(path, { ...value, [key]: null }, `${key}: null`)),
          set(path, { ...value, notASetting: 1 }, 'an unknown key'),
          set(path, withOwnKey(value, '__proto__', { polluted: true }), 'an own __proto__ key'),
          set(
            path,
            withOwnKey(value, 'constructor', parsed('{"prototype":{"polluted":true}}')),
            'a constructor key'
          ),
        ]
      : []
  );
  const top = [
    set('notASetting', 1),
    ...PROTO_KEYS.map((key) => set(key, { polluted: true })),
    set('a'.repeat(10_000), 1, '10000-character path'),
    set('', 1, 'an empty path'),
    set('width..depth', 1, 'an empty part'),
  ];
  const input: HostileCase[] = [
    { name: 'input null', raw: null },
    { name: 'input a list', raw: [subject.input(subject.valid.slice(0, 1))] },
    { name: 'input a word', raw: 'apply everything' },
    {
      name: 'summary too long',
      edits: subject.valid.slice(0, 1),
      extra: { summary: LONG_TEXT },
      field: 'summary',
    },
    {
      name: 'summary a number',
      edits: subject.valid.slice(0, 1),
      extra: { summary: 5 },
      field: 'summary',
    },
    {
      name: 'an unknown input field',
      edits: subject.valid.slice(0, 1),
      extra: { force: true },
      field: 'force',
    },
    {
      name: 'an own __proto__ input field',
      raw: Object.assign(
        parsed('{"__proto__":{"polluted":true}}') as object,
        subject.input(subject.valid.slice(0, 1))
      ),
      field: '__proto__',
    },
    ...subject.otherTargets.map((extra) => ({
      name: `another target: ${JSON.stringify(extra)}`,
      edits: subject.valid.slice(0, 1),
      extra,
      field: Object.keys(extra)[0],
    })),
  ];
  return [...numbers, ...lists, ...objects, ...scalars, ...texts, ...nested, ...top, ...input];
}

const reasonOf = (data: unknown): string => {
  const reason = (data as { reason?: unknown } | null)?.reason;
  return typeof reason === 'string' ? reason : '';
};

// The refusal may name the change, a setting inside it, or the setting that it goes through.
const covers = (at: string | null, path: string): boolean =>
  at !== null && (at === path || at.startsWith(`${path}.`) || path.startsWith(`${at}.`));

const polluted = (): boolean =>
  Object.hasOwn(Object.prototype, 'polluted') || Object.hasOwn(Array.prototype, 'polluted');

/**
 * Registers the attack on one proposal tool: each hostile case is refused at
 * once, without a throw, in bounded time, with a refusal that names what it
 * refused, and nothing writes or previews. Valid changes in any key order pass.
 */
export function describeHostileProposals(subject: HostileSubject): void {
  describe(`hostile input to ${subject.name ?? subject.tool}`, () => {
    beforeEach(() => subject.reset());
    afterEach(() => {
      expect(polluted()).toBe(false);
    });

    const one = async (input: unknown): Promise<ProposalRun> => {
      const [run] = await subject.run([{ name: subject.tool, input }]);
      return run;
    };

    it.each(subject.valid.flatMap((edit) => [0, 1, 2].map((shift) => ({ edit, shift }))))(
      'takes $edit.path in key order $shift',
      async ({ edit, shift }) => {
        const input = reordered(subject.input([edit]), shift);
        const plain = JSON.stringify(subject.input([edit]));
        if (shift > 0) expect(JSON.stringify(input)).not.toBe(plain);
        const run = await one(input);
        expect(run.settled, JSON.stringify(run.settled)).toBeNull();
        expect(run.applied).not.toMatchObject({ outcome: 'refused' });
        expect(subject.writes()).toBeGreaterThan(0);
      }
    );

    const cases = hostileCases(subject).map((hostile) => ({
      hostile,
      todo: subject.todo?.(hostile) ?? null,
    }));
    for (const { hostile, todo } of cases) {
      if (todo !== null) it.todo(`refuses ${hostile.name}: ${todo}`);
    }

    it.each(cases.filter(({ todo }) => todo === null).map(({ hostile }) => hostile))(
      'refuses $name',
      async (hostile) => {
        const input =
          hostile.raw !== undefined
            ? hostile.raw
            : subject.input(hostile.edits ?? [], hostile.extra);
        const started = performance.now();
        const run = await one(input);
        const elapsed = performance.now() - started;
        expect(run.settled, 'the refusal goes back at once').toMatchObject({ outcome: 'refused' });
        expect(subject.output.safeParse(run.settled).success, 'the server takes the refusal').toBe(
          true
        );
        if (hostile.path !== undefined) {
          const named = subject.named(hostile.path);
          const refused = JSON.stringify(run.settled);
          if (named === null) {
            expect(subject.at(run.settled), refused).toBeNull();
            expect(reasonOf(run.settled)).toContain(hostile.path.split('.')[0].slice(0, 40));
          } else expect(covers(subject.at(run.settled), named), `${named}: ${refused}`).toBe(true);
          const field = subject.field?.(hostile.path) ?? null;
          // The reason names the field, or the field that the path goes through.
          if (field !== null) {
            const parts = field.split('.').map((part) => part.slice(0, 40));
            expect(
              parts.some((part) => reasonOf(run.settled).includes(part)),
              `${field}: ${refused}`
            ).toBe(true);
          }
        }
        if (hostile.field !== undefined) expect(reasonOf(run.settled)).toContain(hostile.field);
        expect(run.applied).toBeNull();
        expect(subject.writes()).toBe(0);
        expect(subject.previews()).toBe(0);
        expect(elapsed).toBeLessThan(timeLimitMs(100));
      }
    );

    it('refuses two sets of this tool in one request, and a set beside another tool', async () => {
      const valid = subject.input(subject.valid.slice(0, 1));
      for (const calls of [
        [
          { name: subject.tool, input: valid },
          { name: subject.tool, input: valid },
        ],
        [
          { name: subject.tool, input: valid },
          { name: subject.neighbour, input: {} },
        ],
      ]) {
        const runs = await subject.run(calls);
        for (const run of runs) expect(run.settled).toMatchObject({ outcome: 'refused' });
      }
      expect(subject.writes()).toBe(0);
      expect(subject.previews()).toBe(0);
    });

    const retarget = subject.retarget;
    it.runIf(retarget !== undefined)(
      'refuses at Apply when the reader opened another target since the card',
      async () => {
        const [run] = await subject.run(
          [{ name: subject.tool, input: subject.input(subject.valid.slice(0, 1)) }],
          retarget
        );
        expect(run.settled).toBeNull();
        expect(run.applied).toMatchObject({ outcome: 'refused' });
        expect(subject.writes()).toBe(0);
      }
    );
  });
}
