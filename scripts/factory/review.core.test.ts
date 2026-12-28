import { describe, expect, it } from 'vitest';
import {
  nextRecord,
  parseAnswer,
  type NewFinding,
  type ReviewAnswer,
  type ReviewRecord,
} from './review.core.ts';

const SHA = 'a'.repeat(40);
const NEXT = 'b'.repeat(40);
const TRIES = {
  checksStillRun: 'Ran the step. It fails as before.',
  stranger: 'Read the triggers.',
};
const FAULT: NewFinding = {
  title: 'The step always passes.',
  file: '.github/workflows/ci.yml:12',
  input: 'A pull request with a bad key.',
  result: 'Exit code 0.',
  expected: 'Exit code 1, as on main.',
};
const answer = (value: Partial<ReviewAnswer> = {}): ReviewAnswer => ({
  tries: TRIES,
  earlier: [],
  findings: [],
  ...value,
});
const message = (value: unknown): string => `Done.\n\n\`\`\`json\n${JSON.stringify(value)}\n\`\`\``;
const record = (value: Partial<ReviewRecord> = {}): ReviewRecord => ({
  sha: SHA,
  startedAt: '2026-12-27T10:00:00Z',
  complete: true,
  open: [],
  closed: [],
  ...value,
});
const OPEN = record({ open: [{ id: 'R1', ...FAULT }] });

describe('parseAnswer', () => {
  it('reads the last JSON block of the message', () => {
    const text = `${message({ findings: [] })}\n\n${message(answer({ findings: [FAULT] }))}`;
    expect(parseAnswer(text, ['ci'], [])).toEqual({
      ok: true,
      answer: answer({ findings: [FAULT] }),
    });
  });

  it.each([
    ['has no JSON block', 'All good.', 'no JSON block'],
    ['has broken JSON', '```json\n{"tries": \n```', 'not valid'],
    ['stops after a draft', `${message(answer())}\n\n\`\`\`json\n{"tries": {`, 'no JSON block'],
    ['leaves out a try', message({ ...answer(), tries: { stranger: 'x' } }), 'checksStillRun'],
    ['has no list of findings', message({ tries: TRIES }), 'no list of findings'],
    [
      'has a finding with no input',
      message({ tries: TRIES, findings: [{ ...FAULT, input: '' }] }),
      'A finding',
    ],
  ])('refuses an answer that %s', (_name, text, reason) => {
    const parsed = parseAnswer(text, ['ci'], []);
    expect(parsed.ok ? '' : parsed.reason).toContain(reason);
  });

  it('refuses an answer that does not decide an open finding', () => {
    expect(parseAnswer(message(answer()), ['ci'], OPEN.open)).toMatchObject({ ok: false });
    const earlier = [{ id: 'R1', state: 'fixed', why: 'The test passes now.' }] as const;
    const decided = message(answer({ earlier }));
    expect(parseAnswer(decided, ['ci'], OPEN.open)).toMatchObject({
      ok: true,
      answer: { earlier },
    });
    expect(
      parseAnswer(message(answer({ earlier: [{ ...earlier[0], state: 'open' }] })), ['ci'], [])
    ).toMatchObject({ ok: false });
    const both = [{ id: 'R1', state: 'open', why: 'Still fails.' } as const, ...earlier];
    expect(parseAnswer(message(answer({ earlier: both })), ['ci'], OPEN.open)).toMatchObject({
      ok: false,
    });
  });
});

describe('nextRecord', () => {
  it('closes what the review closed, and gives a new finding an ID that was never used', () => {
    const last = record({
      open: [
        { id: 'R2', ...FAULT },
        { id: 'R3', ...FAULT },
      ],
      closed: [{ id: 'R1', title: 'Old', state: 'withdrawn' }],
    });
    const next = nextRecord(
      last,
      answer({
        earlier: [
          { id: 'R2', state: 'fixed', why: 'Ran it.' },
          { id: 'R3', state: 'open', why: 'Still fails.' },
        ],
        findings: [FAULT],
      }),
      NEXT,
      '2026-12-27T11:00:00Z'
    );
    expect(next.open.map((f) => f.id)).toEqual(['R3', 'R4']);
    expect(next.closed.map((f) => [f.id, f.state])).toEqual([
      ['R1', 'withdrawn'],
      ['R2', 'fixed'],
    ]);
  });

  it('holds only the latest closed findings, and still gives a new ID', () => {
    let last: ReviewRecord | null = null;
    for (let round = 1; round <= 60; round += 1) {
      const earlier = (last?.open ?? []).map(
        (f) => ({ id: f.id, state: 'fixed', why: 'Ran it.' }) as const
      );
      last = nextRecord(last, answer({ earlier, findings: [FAULT] }), SHA, '');
    }
    expect(last?.open.map((f) => f.id)).toEqual(['R60']);
    expect(last?.closed.map((f) => f.id)).toEqual(
      Array.from({ length: 20 }, (_, i) => `R${i + 40}`)
    );
  });

  it('says when it could not hold each finding', () => {
    const many = answer({ findings: Array.from({ length: 9 }, () => FAULT) });
    expect(nextRecord(null, many, SHA, '')).toMatchObject({ complete: false });
    expect(nextRecord(null, answer({ findings: [FAULT] }), SHA, '').complete).toBe(true);
  });
});
