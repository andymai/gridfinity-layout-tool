import { beforeEach, describe, expect, it } from 'vitest';
import { readsAllowed, useAskAiPrefs } from './askAiPrefs';

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  useAskAiPrefs.setState({ readsAlways: false, readsChat: false, appliedOnce: false });
});

describe('useAskAiPrefs', () => {
  it('lets reads go for this chat until New chat, and always until the reader asks again', () => {
    const prefs = useAskAiPrefs.getState();
    prefs.allowReadsForChat();
    expect(readsAllowed(useAskAiPrefs.getState())).toBe(true);
    expect(sessionStorage.getItem('gridfinity:ask-ai-reads-chat')).toBe('1');
    prefs.newChat();
    expect(readsAllowed(useAskAiPrefs.getState())).toBe(false);
    prefs.allowReadsAlways();
    prefs.newChat();
    expect(readsAllowed(useAskAiPrefs.getState())).toBe(true);
    expect(localStorage.getItem('gridfinity:ask-ai-reads-always')).toBe('1');
    prefs.askBeforeReads();
    expect(readsAllowed(useAskAiPrefs.getState())).toBe(false);
    expect(localStorage.getItem('gridfinity:ask-ai-reads-always')).toBeNull();
  });

  it('remembers the first Apply on this device', () => {
    useAskAiPrefs.getState().markApplied();
    expect(useAskAiPrefs.getState().appliedOnce).toBe(true);
    expect(localStorage.getItem('gridfinity:ask-ai-applied-once')).toBe('1');
  });
});
