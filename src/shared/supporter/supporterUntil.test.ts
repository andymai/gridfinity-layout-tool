import { beforeEach, describe, expect, it } from 'vitest';
import { forgetSupporter, noteSupporter } from './supporterStore';
import { supporterUntil } from './supporterUntil';

const UNTIL = new Date(2999, 0, 30, 12);
const t = (key: string, params?: Record<string, string | number>): string =>
  `${key}${params ? ` ${JSON.stringify(params)}` : ''}`;

describe('supporterUntil', () => {
  beforeEach(() => forgetSupporter());

  it('names the day when the time ends', () => {
    noteSupporter({ supporter: { until: UNTIL.toISOString() } }, 'questions');
    expect(supporterUntil(t, 'en', UNTIL.getTime())).toBe(
      'supporter.until {"date":"Jan\u00A030,\u00A02999"}'
    );
  });

  it('names the membership of a member in each place, because the next payment moves the day', () => {
    noteSupporter({ supporter: { until: UNTIL.toISOString(), member: true } }, 'questions');
    expect(supporterUntil(t, 'en', UNTIL.getTime())).toBe('supporter.member');
  });

  it('names no day for a Supporter with no end, whose time the server only sets ahead', () => {
    noteSupporter({ supporter: { until: UNTIL.toISOString(), noEnd: true } }, 'questions');
    expect(supporterUntil(t, 'en', UNTIL.getTime())).toBe('supporter.noEnd');
  });
});
