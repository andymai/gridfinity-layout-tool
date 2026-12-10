import { CHECK_LIMITS } from '@/agent/contract';
import type { AskCommand } from '@/agent/contract';
import { CheckUnavailable } from '../adapter';
import type { AskAiAdapter } from '../adapter';
import type { AskAiMode } from './askAiMode';

/** A newer action, such as New chat or another question, passed the check while it ran. */
export class CheckPassed extends Error {
  constructor() {
    super('A newer action passed this check.');
  }
}

/**
 * The check command with the findings of the tool as it is now. No check
 * rejects: an empty list would read as a clean result.
 */
export async function freshCheck(
  adapter: AskAiAdapter | null,
  mode: AskAiMode,
  current: () => boolean
): Promise<AskCommand> {
  if (!adapter?.check) throw new CheckUnavailable();
  const findings = await adapter.check();
  if (!current()) throw new CheckPassed();
  return { name: 'check', mode, findings: findings.slice(0, CHECK_LIMITS.FINDINGS) };
}

export const checkErrorKey = (
  error: unknown
): 'askAi.command.checkNothing' | 'askAi.command.checkFailed' =>
  error instanceof CheckUnavailable ? 'askAi.command.checkNothing' : 'askAi.command.checkFailed';
