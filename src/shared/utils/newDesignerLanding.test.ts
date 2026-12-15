// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { isNewDesignerLanding, markNewDesignerLanding } from '@/shared/utils/newDesignerLanding';

describe('newDesignerLanding', () => {
  beforeEach(() => {
    sessionStorage.clear();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    sessionStorage.clear();
  });

  it('reads true after the mark', () => {
    markNewDesignerLanding();
    expect(sessionStorage.getItem('gridfinity-landing-new-designer')).toBe('1');
    expect(isNewDesignerLanding()).toBe(true);
  });

  it('reads false in a fresh session', () => {
    expect(isNewDesignerLanding()).toBe(false);
  });

  it('reads false when storage throws', () => {
    markNewDesignerLanding();
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new DOMException('Storage is blocked', 'SecurityError');
    });
    expect(isNewDesignerLanding()).toBe(false);
  });

  it('does not throw when storage refuses the mark', () => {
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('Storage is blocked', 'SecurityError');
    });
    expect(() => markNewDesignerLanding()).not.toThrow();
  });
});
