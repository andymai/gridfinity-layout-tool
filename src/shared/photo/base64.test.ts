import { describe, expect, it } from 'vitest';
import { toBase64 } from './base64';

describe('toBase64', () => {
  it('encodes bytes', () => {
    expect(toBase64(new Uint8Array([65, 66, 67]))).toBe('QUJD');
    expect(toBase64(new Uint8Array())).toBe('');
  });

  it('encodes more bytes than one call takes as arguments', () => {
    const bytes = new Uint8Array(0x8000 * 2 + 5).fill(255);
    expect(atob(toBase64(bytes))).toHaveLength(bytes.length);
  });
});
