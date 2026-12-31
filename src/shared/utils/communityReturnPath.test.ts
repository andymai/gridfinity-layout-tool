import { describe, it, expect, beforeEach, afterEach, afterAll, vi } from 'vitest';
import {
  loadCommunityReopenDesign,
  loadAuthReturnPath,
  openDesignId,
  saveCommunityReopenDesign,
  saveAuthReturnPath,
  saveToolReturnPath,
} from './communityReturnPath';

const KEY = 'gridfinity-community-return-path-v1';
const REOPEN_KEY = 'gridfinity-community-reopen-design-v1';

function installSessionStorage(): void {
  const store = new Map<string, string>();
  const mock = {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => {
      store.set(key, value);
    },
    removeItem: (key: string) => {
      store.delete(key);
    },
    clear: () => {
      store.clear();
    },
    key: (index: number) => [...store.keys()][index] ?? null,
    get length() {
      return store.size;
    },
  };
  Object.defineProperty(globalThis, 'sessionStorage', {
    value: mock,
    writable: true,
    configurable: true,
  });
}

installSessionStorage();

describe('communityReturnPath', () => {
  beforeEach(() => {
    sessionStorage.clear();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  afterAll(() => {
    Reflect.deleteProperty(globalThis, 'sessionStorage');
  });

  it('round-trips a gallery path', () => {
    saveAuthReturnPath('/community');
    expect(loadAuthReturnPath()).toBe('/community');
  });

  it('round-trips a detail deep link and an author-filtered gallery URL', () => {
    saveAuthReturnPath('/community/d/AbCdEf123456');
    expect(loadAuthReturnPath()).toBe('/community/d/AbCdEf123456');
    saveAuthReturnPath('/community?author=0123456789abcdef0123456789abcdef');
    expect(loadAuthReturnPath()).toBe('/community?author=0123456789abcdef0123456789abcdef');
  });

  it('round-trips a consent request, and refuses another /connect address', () => {
    const path = `/connect?request=${'a'.repeat(43)}`;
    saveAuthReturnPath(path);
    expect(loadAuthReturnPath()).toBe(path);
    saveAuthReturnPath('/connect?error=unavailable');
    expect(loadAuthReturnPath()).toBeNull();
    saveAuthReturnPath(`${path}&next=https://evil.example`);
    expect(loadAuthReturnPath()).toBeNull();
  });

  it('round-trips a tool for a sign-in from beside the work, and refuses any other address there', () => {
    for (const path of ['/designer', '/designer?id=abc-1&bin=b_2', '/baseplate']) {
      saveToolReturnPath(path);
      expect(loadAuthReturnPath()).toBe(path);
    }
    for (const path of [
      '/',
      '/designerfake',
      '/designer?next=https://evil.example',
      '//designer',
    ]) {
      saveToolReturnPath(path);
      expect(loadAuthReturnPath()).toBeNull();
    }
  });

  it('is one-shot', () => {
    saveAuthReturnPath('/community');
    expect(loadAuthReturnPath()).toBe('/community');
    expect(loadAuthReturnPath()).toBeNull();
  });

  it('refuses non-community paths (the in-app tab on /, arbitrary routes)', () => {
    saveAuthReturnPath('/');
    expect(loadAuthReturnPath()).toBeNull();
    saveAuthReturnPath('/designer?id=abc');
    expect(loadAuthReturnPath()).toBeNull();
    saveAuthReturnPath('/communityfake');
    expect(loadAuthReturnPath()).toBeNull();
  });

  it('refuses a tampered stored record with a non-community path', () => {
    sessionStorage.setItem(KEY, JSON.stringify({ path: '//evil.example', savedAt: Date.now() }));
    expect(loadAuthReturnPath()).toBeNull();
  });

  it('expires after the OAuth window', () => {
    vi.useFakeTimers();
    vi.setSystemTime(1_000_000);
    saveAuthReturnPath('/community');
    vi.setSystemTime(1_000_000 + 10 * 60 * 1000 + 1);
    expect(loadAuthReturnPath()).toBeNull();
  });

  it('removes a malformed record instead of replaying it', () => {
    sessionStorage.setItem(KEY, 'not-json');
    expect(loadAuthReturnPath()).toBeNull();
    expect(sessionStorage.getItem(KEY)).toBeNull();
  });

  describe('reopen design intent', () => {
    it('round-trips a design id, one-shot', () => {
      saveCommunityReopenDesign('AbCdEf123456');
      expect(loadCommunityReopenDesign()).toBe('AbCdEf123456');
      expect(loadCommunityReopenDesign()).toBeNull();
    });

    it('is independent of the return-path slot', () => {
      saveAuthReturnPath('/community');
      saveCommunityReopenDesign('AbCdEf123456');
      expect(loadAuthReturnPath()).toBe('/community');
      expect(loadCommunityReopenDesign()).toBe('AbCdEf123456');
    });

    it('refuses tampered records (empty or oversized ids)', () => {
      sessionStorage.setItem(REOPEN_KEY, JSON.stringify({ designId: '', savedAt: Date.now() }));
      expect(loadCommunityReopenDesign()).toBeNull();
      sessionStorage.setItem(
        REOPEN_KEY,
        JSON.stringify({ designId: 'x'.repeat(65), savedAt: Date.now() })
      );
      expect(loadCommunityReopenDesign()).toBeNull();
    });

    it('expires after the OAuth window', () => {
      vi.useFakeTimers();
      vi.setSystemTime(1_000_000);
      saveCommunityReopenDesign('AbCdEf123456');
      vi.setSystemTime(1_000_000 + 10 * 60 * 1000 + 1);
      expect(loadCommunityReopenDesign()).toBeNull();
    });

    it('removes a malformed record instead of replaying it', () => {
      sessionStorage.setItem(REOPEN_KEY, 'not-json');
      expect(loadCommunityReopenDesign()).toBeNull();
      expect(sessionStorage.getItem(REOPEN_KEY)).toBeNull();
    });
  });
});

const at = (address: string): void =>
  void vi.stubGlobal('window', { location: new URL(address, 'https://app.test') });

describe('openDesignId', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('reads the design from the address of the designer', () => {
    at('/designer?id=d-1');
    expect(openDesignId('designer')).toBe('d-1');
  });

  it.each([
    ['another tool', '/?id=d-1', 'layout'],
    ['a new design', '/designer', 'designer'],
    ['a value that is no id', '/designer?id=a.b', 'designer'],
  ])('gives none for %s', (_name, address, tool) => {
    at(address);
    expect(openDesignId(tool)).toBeUndefined();
  });
});
