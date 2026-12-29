import workerUrl from '@/features/generation/worker/generation.worker?worker&url';
import { answeringServer } from '@/shared/generation/wasmLoadError';
import type { ScriptAnswer } from '@/shared/generation/workerStartError';

const RELOAD_LIMIT_MS = 5_000;

export async function reloadWorkerScript(request: AbortController): Promise<ScriptAnswer> {
  let answer: ScriptAnswer = { status: 0, server: 'unknown', mitigated: null };
  const timer = setTimeout(() => request.abort(), RELOAD_LIMIT_MS);
  try {
    const response = await fetch(workerUrl, { cache: 'reload', signal: request.signal });
    answer = { status: response.status, ...answeringServer(response) };
    await response.arrayBuffer();
  } catch {
    // The next try asks for the script itself, and its error carries this answer.
  } finally {
    clearTimeout(timer);
  }
  return answer;
}
