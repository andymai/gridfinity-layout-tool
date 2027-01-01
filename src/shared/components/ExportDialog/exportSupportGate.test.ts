// @vitest-environment jsdom
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { claimKofiAsk, kofiAskFree } from '@/shared/support/kofiAsk';
import { readExportCount, recordExportAndShouldPromptSupport } from './exportSupportGate';

const KEY = 'gridfinity-export-support-v1';

describe('recordExportAndShouldPromptSupport', () => {
  beforeEach(() => {
    localStorage.clear();
    vi.useRealTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('does not prompt on the first-ever export (too early to ask)', () => {
    expect(recordExportAndShouldPromptSupport()).toBe(false);
  });

  it('prompts on the second export (a returning maker)', () => {
    expect(recordExportAndShouldPromptSupport()).toBe(false); // 1st
    expect(recordExportAndShouldPromptSupport()).toBe(true); // 2nd
  });

  it('does not prompt again within the cooldown window', () => {
    recordExportAndShouldPromptSupport(); // 1st
    expect(recordExportAndShouldPromptSupport()).toBe(true); // 2nd — shown
    expect(recordExportAndShouldPromptSupport()).toBe(false); // 3rd — cooling down
    expect(recordExportAndShouldPromptSupport()).toBe(false); // 4th — still cooling
  });

  it('recovers from a malformed payload instead of being permanently suppressed', () => {
    localStorage.setItem(KEY, '{"exportCount":"oops"}'); // non-numeric count
    expect(recordExportAndShouldPromptSupport()).toBe(false); // counts as 1st
    expect(recordExportAndShouldPromptSupport()).toBe(true); // 2nd → shown
  });

  it('treats an unparseable lastShown timestamp as cooled down', () => {
    localStorage.setItem(KEY, JSON.stringify({ exportCount: 5, lastShown: 'not-a-date' }));
    expect(recordExportAndShouldPromptSupport()).toBe(true);
  });

  it('prompts again after the cooldown expires', () => {
    recordExportAndShouldPromptSupport(); // 1st
    expect(recordExportAndShouldPromptSupport()).toBe(true); // 2nd — shown, stamps cooldown

    // Backdate the stored lastShown beyond the 30-day cooldown, and the week's ask with it.
    const longAgo = Date.now() - 31 * 24 * 60 * 60 * 1000;
    const state = JSON.parse(localStorage.getItem(KEY) as string);
    state.lastShown = new Date(longAgo).toISOString();
    localStorage.setItem(KEY, JSON.stringify(state));
    localStorage.setItem('gridfinity-kofi-ask-v1', JSON.stringify({ lastAsk: longAgo }));

    expect(recordExportAndShouldPromptSupport()).toBe(true);
  });

  it('takes the Ko-fi ask of the week when it shows', () => {
    recordExportAndShouldPromptSupport(); // 1st
    expect(kofiAskFree()).toBe(true);
    expect(recordExportAndShouldPromptSupport()).toBe(true); // 2nd — shown
    expect(kofiAskFree()).toBe(false);
  });

  it('does not prompt when another Ko-fi ask took the week, and keeps its own cooldown free', () => {
    recordExportAndShouldPromptSupport(); // 1st
    claimKofiAsk();
    expect(recordExportAndShouldPromptSupport()).toBe(false);
    expect(JSON.parse(localStorage.getItem(KEY) as string).lastShown).toBeUndefined();
  });

  it('leaves the week free when its own rules refuse', () => {
    expect(recordExportAndShouldPromptSupport()).toBe(false); // 1st
    expect(kofiAskFree()).toBe(true);
  });
});

describe('readExportCount', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it('reads zero before any export, then every recorded export', () => {
    expect(readExportCount()).toBe(0);
    recordExportAndShouldPromptSupport();
    recordExportAndShouldPromptSupport();
    expect(readExportCount()).toBe(2);
  });

  it('reads zero from a malformed record', () => {
    localStorage.setItem(KEY, JSON.stringify({ exportCount: 'many' }));
    expect(readExportCount()).toBe(0);
  });
});
