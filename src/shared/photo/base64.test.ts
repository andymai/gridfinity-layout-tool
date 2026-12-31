import { describe, expect, it } from 'vitest';
import { toBase64 } from './base64';

describe('toBase64', () => {
  it('encodes bytes', () => {
    expect(toBase64(new Uint8Array([65, 66, 67]))).toBe('QUJD');
    expect(toBase64(new Uint8Array())).toBe('');
  });

  it('encodes each chunk of a long input one time, in order', () => {
    const bytes = Uint8Array.from({ length: 0x8000 * 2 + 5 }, (_, i) => (i * 31 + (i >> 8)) % 256);
    expect(toBase64(bytes)).toBe(Buffer.from(bytes).toString('base64'));
  });
});
