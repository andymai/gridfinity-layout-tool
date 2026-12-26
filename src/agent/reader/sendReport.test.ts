import { describe, expect, it } from 'vitest';
import { REPORT_TEXT_MAX, sendReportData } from '../contract/sendReport';
import { readReport } from './sendReport';

const report = { kind: 'problem', text: 'The export has no bins.' };

describe('readReport', () => {
  it('gives the text as the card shows it and the server gets it', () => {
    expect(readReport({ ...report, text: '  The export has no bins.\n' })).toEqual({ report });
    // The server strips these, so the card must not show them.
    expect(readReport({ ...report, text: 'The export\u0000 has no bins.\u0007' })).toEqual({
      report,
    });
  });

  it.each([
    ['no text', { ...report, text: '  ' }, 'text'],
    ['a text of control bytes only', { ...report, text: '\u0000\u0007' }, 'text'],
    ['a long text', { ...report, text: 'x'.repeat(REPORT_TEXT_MAX + 1) }, 'text'],
    ['another kind', { ...report, kind: 'praise' }, 'kind'],
    ['a field that the reader would not see', { ...report, email: 'a@b.c' }, 'email'],
    ['no object', null, 'nothing else'],
  ])('refuses %s, and names the problem', (_name, input, named) => {
    const read = readReport(input);
    expect(read).toMatchObject({ refused: { outcome: 'refused' } });
    if (!('refused' in read)) throw new Error('not refused');
    expect(sendReportData.safeParse(read.refused).success).toBe(true);
    expect(JSON.stringify(read.refused)).toContain(named);
  });

  it('says what a report takes, with both bounds of its text', () => {
    expect(readReport({})).toMatchObject({
      refused: {
        reason: expect.stringContaining(
          `kind, which is "problem" or "request", and text of 1 to ${REPORT_TEXT_MAX} characters`
        ) as unknown,
      },
    });
  });
});
