import { beforeEach, describe, expect, it } from 'vitest';
import type { PreparedCall } from '@/agent/client/session';
import { interpolate } from '@/i18n/interpolate';
import en from '@/i18n/locales/en';
import { reportApply, useApplyReport } from './applyReport';

const t = (key: string, vars?: Record<string, string | number>): string =>
  interpolate(en[key] ?? key, vars);
const call = (tool?: string): PreparedCall => ({
  id: 'toolu_1',
  kind: 'change',
  title: 'Make it taller',
  preview: null,
  data: { tool, input: {} },
  unavailable: false,
});
const build = (state: string, message?: string) => ({
  state,
  failure: message === undefined ? null : { message, engine: false },
});
const report = () => useApplyReport.getState().report;

describe('reportApply', () => {
  beforeEach(() => useApplyReport.setState({ report: null }));

  it.each([
    ['a change', { outcome: 'applied' }, 'Applied', 'success', true],
    ['a built change', { outcome: 'applied', build: build('built') }, 'Applied', 'success', true],
    [
      'changed pockets',
      { outcome: 'applied', added: 0, changed: 2, removed: 0 },
      'Applied',
      'success',
      true,
    ],
    [
      'a pack that only names a smaller bin',
      { outcome: 'applied', added: 0, changed: 0, removed: 0, room: [{ path: 'width', value: 2 }] },
      'Applied',
      'success',
      false,
    ],
    ['a new design', { outcome: 'applied', created: true }, 'New design created', 'success', false],
    [
      'a failed build',
      { outcome: 'applied', build: build('failed', 'Too thin.') },
      'The preview did not build: Too thin.',
      'error',
      true,
    ],
    [
      'a new design that did not build',
      { outcome: 'applied', created: true, build: build('failed', 'Too thin.') },
      'The preview did not build: Too thin.',
      'error',
      false,
    ],
    [
      'a refusal',
      { outcome: 'refused', reason: 'For the model.' },
      'The app could not apply this change. Try again.',
      'error',
      false,
    ],
    ['a throw', null, 'The app could not apply this change. Try again.', 'error', false],
    [
      'a refusal after some designs were saved',
      { outcome: 'refused', reason: 'For the model.', made: [{ name: 'A', designId: 'a' }] },
      'The saved designs are in your library. If one is missing, ask for it again.',
      'error',
      false,
    ],
  ] as const)('words %s', (_name, result, message, type, undoes) => {
    reportApply(call('design'), result, t);
    expect(report()).toEqual({ callId: 'toolu_1', message, type, undoes });
  });

  it('leaves a change of the layout to its own tool', () => {
    reportApply(call(), { outcome: 'applied' }, t);
    expect(report()).toBeNull();
  });
});
