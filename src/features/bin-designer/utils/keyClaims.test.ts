import { describe, expect, it } from 'vitest';
import { claimKeys, isKeyClaimed } from './keyClaims';

const key = (name: string) => ({ key: name }) as KeyboardEvent;

describe('key claims', () => {
  it('holds a key until its claim is released', () => {
    const release = claimKeys((e) => e.key === 'p');
    expect(isKeyClaimed(key('p'))).toBe(true);
    expect(isKeyClaimed(key('x'))).toBe(false);
    release();
    expect(isKeyClaimed(key('p'))).toBe(false);
  });

  it('keeps a key that two editors claim until both let go', () => {
    const everyKey = (): boolean => true;
    const releases = [claimKeys(everyKey), claimKeys(everyKey)];
    releases[0]();
    expect(isKeyClaimed(key('p'))).toBe(true);
    releases[1]();
    expect(isKeyClaimed(key('p'))).toBe(false);
  });
});
