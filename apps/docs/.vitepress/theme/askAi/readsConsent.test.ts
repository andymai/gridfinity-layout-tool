// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import {
  allowReadsForChat,
  forgetReadsForChat,
  readsAllowedForChat,
  readsGoWithoutCard,
} from './readsConsent';

afterEach(() => sessionStorage.clear());

describe('reads for this chat', () => {
  it('lasts until a new chat, apart from the choice of the app chat', () => {
    expect(readsAllowedForChat()).toBe(false);
    sessionStorage.setItem('gridfinity:ask-ai-reads-chat', '1');
    expect(readsAllowedForChat()).toBe(false);
    allowReadsForChat();
    expect(readsAllowedForChat()).toBe(true);
    forgetReadsForChat();
    expect(readsAllowedForChat()).toBe(false);
    expect(sessionStorage.getItem('gridfinity:ask-ai-reads-chat')).toBe('1');
  });

  it('skips the card only for reads that the reader allowed, never for changes', () => {
    const loaded = { loading: false, readable: true, opensChanges: false };
    expect(readsGoWithoutCard({ ...loaded, allowed: true })).toBe(true);
    expect(readsGoWithoutCard({ ...loaded, allowed: false })).toBe(false);
    // Nothing that this browser can read still needs the card to say so.
    expect(readsGoWithoutCard({ ...loaded, allowed: true, readable: false })).toBe(false);
    expect(readsGoWithoutCard({ ...loaded, allowed: true, opensChanges: true })).toBe(false);
  });

  it('keeps an allowed card hidden while its reads load, so it does not flash', () => {
    const loading = { loading: true, readable: false, opensChanges: false };
    expect(readsGoWithoutCard({ ...loading, allowed: true })).toBe(true);
    expect(readsGoWithoutCard({ ...loading, allowed: false })).toBe(false);
  });
});
