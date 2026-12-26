import { describe, it, expect, vi } from 'vitest';
import { onMediaQueryChange } from '@/shared/utils/mediaQueryListener';

function asMediaQueryList(value: object): MediaQueryList {
  return value as MediaQueryList;
}

describe('onMediaQueryChange', () => {
  it('uses addEventListener and removeEventListener when present', () => {
    const query = {
      matches: false,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      addListener: vi.fn(),
      removeListener: vi.fn(),
    };
    const handler = vi.fn();

    const stop = onMediaQueryChange(asMediaQueryList(query), handler);
    expect(query.addEventListener).toHaveBeenCalledWith('change', handler);
    expect(query.addListener).not.toHaveBeenCalled();

    stop();
    expect(query.removeEventListener).toHaveBeenCalledWith('change', handler);
    expect(query.removeListener).not.toHaveBeenCalled();
  });

  it('falls back to addListener and removeListener', () => {
    const query = { matches: false, addListener: vi.fn(), removeListener: vi.fn() };
    const handler = vi.fn();

    const stop = onMediaQueryChange(asMediaQueryList(query), handler);
    expect(query.addListener).toHaveBeenCalledWith(handler);

    stop();
    expect(query.removeListener).toHaveBeenCalledWith(handler);
  });

  it('skips the subscription when no listener API exists', () => {
    const stop = onMediaQueryChange(asMediaQueryList({ matches: true }), vi.fn());
    expect(() => stop()).not.toThrow();
  });
});
