import { CHECK_LIMITS } from '@/agent/contract';
import type { AskCommand, CheckFinding } from '@/agent/contract';
import { err, ok } from '@/core/result';
import type { Result } from '@/core/result';
import { CheckUnavailable } from '../adapter';
import type { AskAiAdapter } from '../adapter';
import type { AskAiMode } from './askAiMode';

/**
 * Why a check sends nothing: the tool has nothing to check, the check
 * failed, or a newer action (New chat, another question) passed it.
 */
export type CheckRefusal = 'nothing' | 'failed' | 'passed';

/**
 * The check command with the findings of the tool as it is now. A tool with
 * no checks is refused: an empty list would read as a clean result.
 */
export async function freshCheck(
  adapter: AskAiAdapter | null,
  mode: AskAiMode,
  current: () => boolean
): Promise<Result<AskCommand, CheckRefusal>> {
  if (!adapter?.check) return err('nothing');
  let found: Result<readonly CheckFinding[], CheckRefusal>;
  try {
    found = ok(await adapter.check());
  } catch (error) {
    found = err(error instanceof CheckUnavailable ? 'nothing' : 'failed');
  }
  if (!current()) return err('passed');
  if (!found.ok) return err(found.error);
  return ok({ name: 'check', mode, findings: found.value.slice(0, CHECK_LIMITS.FINDINGS) });
}

const CLEAN_ANSWERS: Readonly<Record<AskAiMode, string>> = {
  layout: 'askAi.check.clean.layout',
  designer: 'askAi.check.clean.designer',
  baseplate: 'askAi.check.clean.baseplate',
};

/**
 * The key of the answer that the app gives itself when the checks find nothing, or null when
 * Ask AI must answer. The checks do not cover a failed build or a warning of the preview, so
 * with one on screen the answer would be a false all-clear.
 */
export function cleanAnswerKey(command: AskCommand, adapter: AskAiAdapter | null): string | null {
  if (command.name !== 'check' || command.findings.length > 0) return null;
  return adapter?.onScreen?.() === undefined ? CLEAN_ANSWERS[command.mode] : null;
}

export const checkErrorKey = (
  refusal: Exclude<CheckRefusal, 'passed'>
): 'askAi.command.checkNothing' | 'askAi.command.checkFailed' =>
  refusal === 'nothing' ? 'askAi.command.checkNothing' : 'askAi.command.checkFailed';
