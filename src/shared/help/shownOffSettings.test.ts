import { describe, expect, it } from 'vitest';
import { showOffSettings, shownOffSettings } from './shownOffSettings';

describe('shownOffSettings', () => {
  it('asks the panel that shows, and none after it closes', () => {
    expect(shownOffSettings()('lid')).toBeNull();
    const close = showOffSettings(() => (id) => (id === 'lid' ? { reason: 'no lip' } : null));
    expect(shownOffSettings()('lid')?.reason).toBe('no lip');
    expect(shownOffSettings()('base')).toBeNull();
    close();
    expect(shownOffSettings()('lid')).toBeNull();
  });

  it('keeps the next panel when the last one closes after it opened', () => {
    const closeFirst = showOffSettings(() => () => ({ reason: 'first' }));
    const closeSecond = showOffSettings(() => () => ({ reason: 'second' }));
    closeFirst();
    expect(shownOffSettings()('lid')?.reason).toBe('second');
    closeSecond();
  });
});
