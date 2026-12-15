import { describe, expect, it } from 'vitest';
import { toolFailure, withFailureNote } from './toolFailure.js';
import type { FailureNote } from './toolFailure.js';

describe('toolFailure', () => {
  it('returns a failed result with the text', () => {
    expect(toolFailure('input', 'Give a name.')).toEqual({
      content: [{ type: 'text', text: 'Give a name.' }],
      isError: true,
    });
  });

  it('notes nothing and does not throw outside a request', () => {
    expect(() => toolFailure('crash', 'The server failed.')).not.toThrow();
  });

  it('notes the reason for the request that it runs in', async () => {
    const note: FailureNote = {};
    const other: FailureNote = {};
    await Promise.all([
      withFailureNote(note, async () => {
        await Promise.resolve();
        toolFailure('gone', 'No item has this id.');
      }),
      withFailureNote(other, () => Promise.resolve()),
    ]);
    expect(note.reason).toBe('gone');
    expect(other.reason).toBeUndefined();
  });
});
