import { describe, expect, it } from 'vitest';
import { formatPrintTime } from './formatPrintTime';

describe('formatPrintTime', () => {
  it('formats minutes under 60 as Xm', () => {
    expect(formatPrintTime(30)).toBe('30m');
    expect(formatPrintTime(59)).toBe('59m');
  });

  it('formats exactly 60 minutes as 1h', () => {
    expect(formatPrintTime(60)).toBe('1h');
  });

  it('formats hours + minutes as XhYm', () => {
    expect(formatPrintTime(90)).toBe('1h 30m');
    expect(formatPrintTime(135)).toBe('2h 15m');
  });

  it('formats exact hours without minutes', () => {
    expect(formatPrintTime(120)).toBe('2h');
    expect(formatPrintTime(180)).toBe('3h');
  });
});
