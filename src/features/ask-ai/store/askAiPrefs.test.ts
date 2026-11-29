import { beforeEach, describe, expect, it } from 'vitest';
import { useAskAiPrefs } from './askAiPrefs';

beforeEach(() => {
  localStorage.clear();
  useAskAiPrefs.setState({ appliedOnce: false });
});

describe('useAskAiPrefs', () => {
  it('remembers the first Apply on this device', () => {
    useAskAiPrefs.getState().markApplied();
    expect(useAskAiPrefs.getState().appliedOnce).toBe(true);
    expect(localStorage.getItem('gridfinity:ask-ai-applied-once')).toBe('1');
  });
});
