import { createHmac } from 'crypto';
import { describe, expect, it } from 'vitest';
import { TRACE_TOKEN_TTL_SECONDS, mintTraceToken, traceTokenValid } from './traceToken.js';

// The same literal sits in services/trace/tests/test_tokens.py: if either side
// changes the format, one of the two tests fails.
const PARITY_TOKEN =
  'v1.eyJleHAiOjE3MDAwMDAzMDAsIm5vbmNlIjoiMDAwMDAwMDAtMDAwMC00MDAwLTgwMDAtMDAwMDAwMDAwMDAwIn0.zbqGY4j0XbiNeiCzkbmLluXiWah1cRGreN30KzdhT9w';
const NOW = 1_700_000_000;

describe('trace tokens', () => {
  it('signs the format the trace service verifies', () => {
    expect(mintTraceToken('parity-secret', NOW, '00000000-0000-4000-8000-000000000000')).toBe(
      PARITY_TOKEN
    );
  });

  it('holds until it expires', () => {
    const token = mintTraceToken('s', NOW);
    expect(traceTokenValid('s', token, NOW)).toBe(true);
    expect(traceTokenValid('s', token, NOW + TRACE_TOKEN_TTL_SECONDS - 1)).toBe(true);
    expect(traceTokenValid('s', token, NOW + TRACE_TOKEN_TTL_SECONDS)).toBe(false);
  });

  it('refuses another secret, an edited payload and a malformed token', () => {
    const token = mintTraceToken('s', NOW);
    expect(traceTokenValid('other', token, NOW)).toBe(false);
    const [v, , sig] = token.split('.');
    const later = Buffer.from(JSON.stringify({ exp: NOW + 99_999, nonce: 'x' })).toString(
      'base64url'
    );
    expect(traceTokenValid('s', `${v}.${later}.${sig}`, NOW)).toBe(false);
    expect(traceTokenValid('s', 'v1.only-two', NOW)).toBe(false);
    expect(traceTokenValid('s', `v2.${token.slice(3)}`, NOW)).toBe(false);
  });

  it('refuses a signed token without a nonce, as the service does', () => {
    for (const claims of [
      { exp: NOW + 300 },
      { exp: NOW + 300, nonce: '' },
      { exp: NOW + 300, nonce: 7 },
    ]) {
      const signed = `v1.${Buffer.from(JSON.stringify(claims)).toString('base64url')}`;
      const sig = createHmac('sha256', 's').update(signed).digest('base64url');
      expect(traceTokenValid('s', `${signed}.${sig}`, NOW)).toBe(false);
    }
  });
});
