import { describe, expect, it, vi } from 'vitest';
import { areTypeFontsLoaded, didTypeFontsFail, ensureTypeFonts } from './typeFontRegistry';

const state = vi.hoisted(() => ({ imports: 0 }));

// The first import fails the way a chunk does offline; later ones succeed.
vi.mock('opentype.js', () => {
  state.imports += 1;
  if (state.imports === 1) throw new Error('Failed to fetch dynamically imported module');
  return { parse: () => ({}) };
});

describe('type font registry after a failed module import', () => {
  it('imports the font parser again on retry', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(() => Promise.resolve(new Response(new ArrayBuffer(8))))
    );

    ensureTypeFonts(['atkinson']);
    await vi.waitFor(() => expect(didTypeFontsFail(['atkinson'])).toBe(true));

    ensureTypeFonts(['atkinson']);
    await vi.waitFor(() => expect(areTypeFontsLoaded(['atkinson'])).toBe(true));
    expect(state.imports).toBe(2);
    vi.unstubAllGlobals();
  });
});
