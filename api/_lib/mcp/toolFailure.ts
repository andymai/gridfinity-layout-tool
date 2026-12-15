import { AsyncLocalStorage } from 'node:async_hooks';
import type { SaveRefusal } from './accountStoreTypes.js';

export type McpFailure = SaveRefusal | 'input' | 'scope' | 'crash';

export interface FailureNote {
  reason?: McpFailure;
}

const notes = new AsyncLocalStorage<FailureNote>();

export function withFailureNote<T>(note: FailureNote, serve: () => Promise<T>): Promise<T> {
  return notes.run(note, serve);
}

export function toolFailure(reason: McpFailure, text: string) {
  const note = notes.getStore();
  if (note) note.reason = reason;
  return { content: [{ type: 'text' as const, text }], isError: true as const };
}
