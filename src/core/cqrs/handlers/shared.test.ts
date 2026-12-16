import { describe, it, expect, beforeEach } from 'vitest';
import { resetVersionCounters } from './shared';

describe('shared handler utilities', () => {
  beforeEach(() => {
    resetVersionCounters();
  });

  describe('resetVersionCounters', () => {
    it('resets without error', () => {
      expect(() => resetVersionCounters()).not.toThrow();
    });
  });
});
