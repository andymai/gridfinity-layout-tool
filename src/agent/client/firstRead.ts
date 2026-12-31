import type { Conversation } from '@/agent/client/history';
import type { Exchange, SessionHost } from '@/agent/client/sessionTypes';

type ReadHost = Pick<SessionHost, 'state' | 'firstRead' | 'prepareCalls'>;

const FIRST_READ_MS = 500;

export function takeFirstRead(
  host: ReadHost,
  chat: Conversation,
  asked: Exchange,
  signal: AbortSignal
): Promise<void> | null {
  const isAlone = host.state.exchanges.every((item) => item.id === asked.id || item.local);
  const isFirst = chat.turns.length === 0 && !chat.summary && !chat.earlier?.length;
  if (!isAlone || !isFirst || asked.command !== undefined || asked.photo !== undefined) return null;
  const name = host.firstRead?.(asked.page) ?? null;
  return name === null ? null : runRead(host, name, asked, signal);
}

async function runRead(
  host: ReadHost,
  name: string,
  asked: Exchange,
  signal: AbortSignal
): Promise<void> {
  const limit = new AbortController();
  const end = (): void => limit.abort();
  const ended = new Promise<null>((resolve) => {
    limit.signal.addEventListener('abort', () => resolve(null));
  });
  const timer = setTimeout(end, FIRST_READ_MS);
  signal.addEventListener('abort', end);
  try {
    const run = host.prepareCalls([{ id: 'first-read', name, input: {} }], limit.signal);
    const call = (await Promise.race([run, ended]))?.at(0);
    if (call && !call.unavailable && host.firstRead?.(asked.page) === name) {
      asked.read = { name, data: call.data };
      asked.personal = true;
    }
  } catch {
    // The model can still ask for the read itself.
  } finally {
    clearTimeout(timer);
    signal.removeEventListener('abort', end);
  }
  signal.throwIfAborted();
}
