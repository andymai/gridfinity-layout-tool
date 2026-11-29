import type { StoredTurn } from './history';
import type { BrowserCall, Exchange, NoticeCode } from './sessionTypes';

export const statusOf = (exchange: Exchange): Exchange['status'] => exchange.status;

export function isLive(exchange: Exchange): boolean {
  return exchange.status === 'waiting' || exchange.status === 'streaming';
}

export const STREAM_NOTICES: ReadonlySet<string> = new Set(['refusal', 'truncated', 'resting']);

export function errorNotice(status: number, code: unknown): NoticeCode {
  if (code === 'RESTING') return 'resting';
  if (status === 429) return 'rateLimited';
  if (status === 413) return 'tooLong';
  if (code === 'busy') return 'busy';
  return 'failed';
}

export function isCall(value: unknown): value is BrowserCall {
  return (
    typeof value === 'object' &&
    value !== null &&
    typeof (value as { id?: unknown }).id === 'string' &&
    typeof (value as { name?: unknown }).name === 'string'
  );
}

export const sendable = (turns: readonly StoredTurn[]): unknown[] =>
  turns.map(({ traceId: _local, plans: _drawn, ...turn }) => turn);

export function exchange(id: number, question: string): Exchange {
  return {
    id,
    question,
    text: '',
    thinking: '',
    steps: [],
    plans: {},
    status: 'waiting',
    request: null,
    personal: false,
    notice: null,
    applied: false,
    traceId: null,
    feedback: null,
    stored: false,
  };
}

export function settleSteps(current: Exchange): void {
  current.steps = current.steps.map((step) =>
    step.state === 'running' ? { ...step, state: 'error' } : step
  );
}
