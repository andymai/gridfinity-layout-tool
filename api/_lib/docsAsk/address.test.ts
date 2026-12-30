import { describe, expect, it } from 'vitest';
import { addressGroup } from './address.js';

describe('addressGroup', () => {
  it('is the address, or the /64 of a home', () => {
    expect(addressGroup('203.0.113.9')).toBe('203.0.113.9');
    expect(addressGroup('2001:db8:12:3400:a1b2:c3d4:e5f6:789')).toBe('2001:db8:12:3400::/64');
    expect(addressGroup('2001:0DB8:0012:3400::1')).toBe('2001:db8:12:3400::/64');
    expect(addressGroup('2001:db8::1')).toBe('2001:db8:0:0::/64');
    expect(addressGroup('::1')).toBe('0:0:0:0::/64');
    expect(addressGroup('2001:db8:12:3401::1')).toBe('2001:db8:12:3401::/64');
    // An IPv4 address in IPv6 form is that IPv4 address.
    expect(addressGroup('::ffff:203.0.113.9')).toBe('203.0.113.9');
  });
});
