// @vitest-environment jsdom
import { getConfig } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { WAIT_TIMEOUT_MS } from '@/test/waitTimeout';

describe('the wait limit', () => {
  it('holds for a hook test that the unit project runs in jsdom', () => {
    expect(getConfig().asyncUtilTimeout).toBe(WAIT_TIMEOUT_MS);
  });
});
