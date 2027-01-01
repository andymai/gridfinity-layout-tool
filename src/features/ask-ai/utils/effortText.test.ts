import { describe, expect, it } from 'vitest';
import en from '@/i18n/locales/en';
import { restTime } from '@/shared/utils/restTime';
import { NO_ALLOWANCE } from '../hooks/useAllowance';
import type { EffortNow } from '../hooks/useEffort';
import { effortText } from './effortText';

const BACK = new Date(2026, 11, 30, 16, 0).getTime();
const MORE = BACK - 3_600_000;
const t = (key: string, params: Record<string, string | number> = {}): string =>
  Object.entries(params).reduce(
    (text, [name, value]) => text.replace(`{${name}}`, String(value)),
    en[key] ?? key
  );

// A Supporter with the allowance and the free questions used up: two sentences.
const effort: EffortNow = {
  on: 'standard',
  wanted: 'standard',
  price: 0,
  usedUp: { quick: false, standard: false, deep: true },
  standardFree: true,
  standardRest: null,
  quickForFree: false,
  standardADay: 5,
  quickADay: 50,
  left: { standard: 0, quick: 0, until: BACK },
  credits: null,
  allowance: {
    ...NO_ALLOWANCE,
    givesDeep: true,
    until: BACK,
    low: { left: 0, moreAt: MORE },
    timeHelps: true,
  },
};

describe('effortText', () => {
  const used = 'You have used all of your AI for now.';
  const more = (locale: string): string => `More comes at ${restTime(locale, MORE)}.`;

  it.each(['en', 'ko', 'de'])('puts a space between two sentences in %s', (locale) => {
    expect(effortText(effort, t, locale)).toBe(`${used} ${more(locale)}`);
  });

  it.each(['ja', 'zh-CN'])('puts no space between two sentences in %s', (locale) => {
    expect(effortText(effort, t, locale)).toBe(`${used}${more(locale)}`);
  });
});
