import workerUrl from '@/features/generation/worker/generation.worker?worker&url';
import { answeringServer } from '@/shared/generation/wasmLoadError';
import type { ScriptAnswer } from '@/shared/generation/workerStartError';
import { timeoutSignal } from '@/shared/utils/timeoutSignal';

const RELOAD_LIMIT_MS = 5_000;

export async function reloadWorkerScript(): Promise<ScriptAnswer> {
  let answer: ScriptAnswer = { status: 0, server: 'unknown', mitigated: null };
  try {
    const response = await fetch(workerUrl, {
      cache: 'reload',
      signal: timeoutSignal(RELOAD_LIMIT_MS),
    });
    answer = { status: response.status, ...answeringServer(response) };
    await response.arrayBuffer();
  } catch {
    // The next try asks for the script itself, and its error carries this answer.
  }
  return answer;
}
