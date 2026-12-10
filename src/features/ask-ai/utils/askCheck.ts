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

export const checkErrorKey = (
  refusal: Exclude<CheckRefusal, 'passed'>
): 'askAi.command.checkNothing' | 'askAi.command.checkFailed' =>
  refusal === 'nothing' ? 'askAi.command.checkNothing' : 'askAi.command.checkFailed';
