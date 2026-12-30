import type { VercelRequest } from '@vercel/node';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { photoTraceAccess } from './access.js';

const mocks = vi.hoisted(() => ({ staffAccount: vi.fn() }));
vi.mock('../docsAsk/access.js', () => ({ staffAccount: mocks.staffAccount }));

const req = {} as VercelRequest;

describe('photoTraceAccess', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    mocks.staffAccount.mockReset();
  });

  it('is closed unless the switch is on', async () => {
    vi.stubEnv('ANTHROPIC_API_KEY', 'key');
    for (const flag of [undefined, '', 'false', 'TRUE', '1']) {
      vi.stubEnv('PHOTO_TRACE_ENABLED', flag);
      expect(await photoTraceAccess(req)).toBe('closed');
    }
    vi.stubEnv('PHOTO_TRACE_ENABLED', 'true');
    expect(await photoTraceAccess(req)).toBe('everyone');
  });

  it('is closed with no API key, as on a self-hosted build', async () => {
    vi.stubEnv('ANTHROPIC_API_KEY', '');
    vi.stubEnv('PHOTO_TRACE_ENABLED', 'true');
    expect(await photoTraceAccess(req)).toBe('closed');
  });

  it('opens staff mode to a staff account only', async () => {
    vi.stubEnv('ANTHROPIC_API_KEY', 'key');
    vi.stubEnv('PHOTO_TRACE_ENABLED', 'staff');
    mocks.staffAccount.mockResolvedValue(false);
    expect(await photoTraceAccess(req)).toBe('closed');
    mocks.staffAccount.mockResolvedValue(true);
    expect(await photoTraceAccess(req)).toBe('staff');
  });
});
