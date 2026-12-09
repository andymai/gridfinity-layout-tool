import { describe, expect, it } from 'vitest';
import type { Step } from '@/agent/client/session';
import en from '@/i18n/locales/en';
import { stepSentence } from './stepText';

const english = (key: string, vars?: Record<string, unknown>): string => {
  const plural = vars?.count === undefined ? key : `${key}_${vars.count === 1 ? 'one' : 'other'}`;
  return (en[plural] ?? en[key] ?? key).replace(/\{(\w+)\}/g, (_, name: string) =>
    String(vars?.[name])
  );
};
const step = (kind: Step['kind'], state: Step['state'] = 'done'): Step => ({
  id: `${kind}-${state}`,
  kind,
  state,
  label: kind,
});

describe('stepSentence', () => {
  it('says what Ask AI did in one sentence, each kind once, in the order it did them', () => {
    expect(
      stepSentence(
        [step('search'), step('read'), step('check'), step('read'), step('plan')],
        english,
        'en'
      )
    ).toBe('Searched the docs, checked the drawer, planned it');
    expect(stepSentence([step('yours')], english, 'en')).toBe('Read your layout');
    expect(stepSentence([step('read')], english, 'en')).toBe('Read the docs');
  });

  it('names the design and the baseplate reads apart from the layout reads', () => {
    const read = (key: string): Step => ({ ...step('yours'), id: key, key });
    expect(
      stepSentence(
        [
          read('readLayout'),
          read('readDesign'),
          read('listDesigns'),
          read('readBaseplate'),
          read('readCutouts'),
        ],
        english,
        'en'
      )
    ).toBe('Read your layout, read your design, read your baseplate');
  });

  it('names a read of the printer settings apart from a read of the layout', () => {
    const read = (key: string): Step => ({ ...step('yours'), id: key, key });
    expect(stepSentence([read('readSettings')], english, 'en')).toBe('Read your printer settings');
    expect(stepSentence([read('readLayout'), read('readSettings')], english, 'en')).toBe(
      'Read your layout, read your printer settings'
    );
  });

  it('names a read of the pockets as a read of the design', () => {
    const read = (key: string): Step => ({ ...step('yours'), id: key, key });
    expect(stepSentence([read('readCutouts')], english, 'en')).toBe('Read your design');
  });

  it('names a trace of a photo apart from the reads of saved data', () => {
    const read = (key: string): Step => ({ ...step('yours'), id: key, key });
    expect(stepSentence([read('readPhotoOutlines'), read('readCutouts')], english, 'en')).toBe(
      'Traced your photo, read your design'
    );
  });

  it('counts the steps that failed, and says nothing without steps', () => {
    expect(stepSentence([step('search'), step('check', 'error')], english, 'en')).toBe(
      'Searched the docs, 1 failed'
    );
    expect(stepSentence([], english, 'en')).toBe('');
  });
});
