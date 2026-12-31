import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { finishKofiHelp, needsKofiHelp } from './kofiHelp';

describe('kofiHelp', () => {
  beforeEach(() => localStorage.clear());
  afterEach(() => vi.restoreAllMocks());

  it('is for each language but English', () => {
    expect(needsKofiHelp('en')).toBe(false);
    expect(needsKofiHelp('de')).toBe(true);
    expect(needsKofiHelp('pt-BR')).toBe(true);
  });

  it('ends when the maker goes on to Ko-fi', () => {
    finishKofiHelp();
    expect(needsKofiHelp('de')).toBe(false);
  });

  it('shows the text when storage is not available', () => {
    vi.spyOn(localStorage, 'getItem').mockImplementation(() => {
      throw new Error('denied');
    });
    vi.spyOn(localStorage, 'setItem').mockImplementation(() => {
      throw new Error('denied');
    });
    expect(() => finishKofiHelp()).not.toThrow();
    expect(needsKofiHelp('de')).toBe(true);
  });
});
