import { createHash, createHmac } from 'crypto';
import { describe, expect, it } from 'vitest';
import {
  TRACE_TOKEN_TTL_SECONDS,
  mintTraceToken,
  relaySigned,
  traceTokenValid,
} from './traceToken.js';

// The same literal sits in services/trace/tests/test_tokens.py: if either side
// changes the format, one of the two tests fails.
const PARITY_TOKEN =
  'v1.eyJleHAiOjE3MDAwMDAzMDAsIm5vbmNlIjoiMDAwMDAwMDAtMDAwMC00MDAwLTgwMDAtMDAwMDAwMDAwMDAwIn0.zbqGY4j0XbiNeiCzkbmLluXiWah1cRGreN30KzdhT9w';
const NOW = 1_700_000_000;
// The literals expire at this time, which pins the format whatever the token's life.
const MINTED = 1_700_000_300 - TRACE_TOKEN_TTL_SECONDS;
// The same literals sit in services/trace/tests: a token for one photo of a
// scan, and the header that the service relays the photo's outlines with.
const SCAN = '3f2504e0-4f89-41d3-9a0c-0305e82c3301';
const PARITY_SCAN_TOKEN =
  'v1.eyJleHAiOjE3MDAwMDAzMDAsIm5vbmNlIjoiMDAwMDAwMDAtMDAwMC00MDAwLTgwMDAtMDAwMDAwMDAwMDAwIiwic2NhbiI6IjNmMjUwNGUwLTRmODktNDFkMy05YTBjLTAzMDVlODJjMzMwMSJ9.fRszv589d0OyXJYfA6b6fuuc3O6cy1XgVadoOvbkrGE';
const PARITY_RELAY = 'v1.1700000300.2lxY16Xffpn3yTBkpen9G92_wli6yAkMR2vKyyAv0jo';
// The service signs a relay for 120 s, so it reaches the app before then.
const RELAY_NOW = 1_700_000_200;

describe('trace tokens', () => {
  it('signs the format the trace service verifies', () => {
    expect(mintTraceToken('parity-secret', MINTED, '00000000-0000-4000-8000-000000000000')).toBe(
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

  it('names the scan of a token for one photo, as the service reads it', () => {
    expect(
      mintTraceToken('parity-secret', MINTED, '00000000-0000-4000-8000-000000000000', SCAN)
    ).toBe(PARITY_SCAN_TOKEN);
    expect(traceTokenValid('parity-secret', PARITY_SCAN_TOKEN, NOW)).toBe(true);
  });
});

describe('relayed outlines', () => {
  it('holds a header that the trace service signed for that scan and those outlines', () => {
    expect(relaySigned('parity-secret', SCAN, '<svg/>', PARITY_RELAY, RELAY_NOW)).toBe(true);
  });

  it('refuses another scan, other outlines, another secret, a late or a malformed header', () => {
    const other = '3f2504e0-4f89-41d3-9a0c-0305e82c3302';
    expect(relaySigned('parity-secret', other, '<svg/>', PARITY_RELAY, RELAY_NOW)).toBe(false);
    expect(relaySigned('parity-secret', SCAN, '<svg />', PARITY_RELAY, RELAY_NOW)).toBe(false);
    expect(relaySigned('other', SCAN, '<svg/>', PARITY_RELAY, RELAY_NOW)).toBe(false);
    expect(relaySigned('parity-secret', SCAN, '<svg/>', PARITY_RELAY, RELAY_NOW + 100)).toBe(false);
    for (const header of [
      undefined,
      '',
      'v1.only',
      'v2.1700000300.x',
      'v1.soon.x',
      `${PARITY_RELAY}.x`,
    ]) {
      expect(relaySigned('parity-secret', SCAN, '<svg/>', header, RELAY_NOW)).toBe(false);
    }
  });

  it('refuses a header that lives longer than the service gives one', () => {
    const exp = NOW + 3600;
    const digest = createHash('sha256').update('<svg/>').digest('hex');
    const mac = createHmac('sha256', 's')
      .update(`relay.v1.${SCAN}.${exp}.${digest}`)
      .digest('base64url');
    expect(relaySigned('s', SCAN, '<svg/>', `v1.${exp}.${mac}`, NOW)).toBe(false);
  });
});
