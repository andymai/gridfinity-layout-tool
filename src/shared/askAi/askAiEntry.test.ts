import { describe, expect, it } from 'vitest';
import { useAskAiEntry } from './askAiEntry';

describe('useAskAiEntry', () => {
  it('starts with no way in, so each entry point hides until the shell sets one', () => {
    expect(useAskAiEntry.getInitialState().ask).toBeNull();
  });
});
