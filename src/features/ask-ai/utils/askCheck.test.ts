import { describe, expect, it } from 'vitest';
import { CHECK_LIMITS } from '@/agent/contract';
import type { CheckFinding } from '@/agent/contract';
import { err, ok } from '@/core/result';
import { CheckUnavailable } from '../adapter';
import type { AskAiAdapter } from '../adapter';
import { checkErrorKey, freshCheck } from './askCheck';

const finding: CheckFinding = { code: 'plateOverDrawer', severity: 'problem', mm: 12 };
const adapterWith = (check: AskAiAdapter['check']): AskAiAdapter => ({
  place: () => 'app/baseplate',
  openDesign: () => null,
  check,
});
const found = (findings: readonly CheckFinding[]) => adapterWith(() => Promise.resolve(findings));

describe('freshCheck', () => {
  it("sends the tool's findings as the check command, up to the limit", async () => {
    const many = Array.from({ length: CHECK_LIMITS.FINDINGS + 3 }, () => finding);
    expect(await freshCheck(found(many), 'baseplate', () => true)).toEqual(
      ok({ name: 'check', mode: 'baseplate', findings: many.slice(0, CHECK_LIMITS.FINDINGS) })
    );
  });

  it('refuses a tool with no checks, because no findings would read as a clean result', async () => {
    expect(await freshCheck(null, 'layout', () => true)).toEqual(err('nothing'));
    expect(await freshCheck(adapterWith(undefined), 'layout', () => true)).toEqual(err('nothing'));
    const unavailable = adapterWith(() => Promise.reject(new CheckUnavailable()));
    expect(await freshCheck(unavailable, 'layout', () => true)).toEqual(err('nothing'));
  });

  it('tells a check that failed from a tool with nothing to check', async () => {
    const offline = adapterWith(() => Promise.reject(new Error('offline')));
    expect(await freshCheck(offline, 'layout', () => true)).toEqual(err('failed'));
  });

  it('refuses a result that a newer action passed while the check ran, a failure too', async () => {
    expect(await freshCheck(found([finding]), 'baseplate', () => false)).toEqual(err('passed'));
    const offline = adapterWith(() => Promise.reject(new Error('offline')));
    expect(await freshCheck(offline, 'baseplate', () => false)).toEqual(err('passed'));
  });
});

describe('checkErrorKey', () => {
  it('words each refusal that the reader sees', () => {
    expect(checkErrorKey('nothing')).toBe('askAi.command.checkNothing');
    expect(checkErrorKey('failed')).toBe('askAi.command.checkFailed');
  });
});
