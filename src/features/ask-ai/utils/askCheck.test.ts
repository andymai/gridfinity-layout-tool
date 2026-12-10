import { describe, expect, it } from 'vitest';
import { CHECK_LIMITS } from '@/agent/contract';
import type { CheckFinding } from '@/agent/contract';
import { CheckUnavailable } from '../adapter';
import type { AskAiAdapter } from '../adapter';
import { CheckPassed, checkErrorKey, freshCheck } from './askCheck';

const finding: CheckFinding = { code: 'plateOverDrawer', severity: 'problem', mm: 12 };
const adapterWith = (findings: readonly CheckFinding[]): AskAiAdapter => ({
  place: () => 'app/baseplate',
  openDesign: () => null,
  check: () => Promise.resolve(findings),
});

describe('freshCheck', () => {
  it("sends the tool's findings as the check command, up to the limit", async () => {
    const many = Array.from({ length: CHECK_LIMITS.FINDINGS + 3 }, () => finding);
    const command = await freshCheck(adapterWith(many), 'baseplate', () => true);
    expect(command).toEqual({
      name: 'check',
      mode: 'baseplate',
      findings: many.slice(0, CHECK_LIMITS.FINDINGS),
    });
  });

  it('refuses a tool with no checks, because no findings would read as a clean result', async () => {
    await expect(freshCheck(null, 'layout', () => true)).rejects.toBeInstanceOf(CheckUnavailable);
    const unchecked: AskAiAdapter = { place: () => 'app/layout', openDesign: () => null };
    await expect(freshCheck(unchecked, 'layout', () => true)).rejects.toBeInstanceOf(
      CheckUnavailable
    );
  });

  it('refuses findings that a newer action passed while the check ran', async () => {
    await expect(
      freshCheck(adapterWith([finding]), 'baseplate', () => false)
    ).rejects.toBeInstanceOf(CheckPassed);
  });
});

describe('checkErrorKey', () => {
  it('tells a tool with nothing to check from a check that failed', () => {
    expect(checkErrorKey(new CheckUnavailable())).toBe('askAi.command.checkNothing');
    expect(checkErrorKey(new Error('offline'))).toBe('askAi.command.checkFailed');
  });
});
