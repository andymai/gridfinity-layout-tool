import { describe, it, expect } from 'vitest';
import {
  isScanPhoneStep,
  isScanSeq,
  isValidScanToken,
  scanStepMember,
  shownScanStep,
  validateScanSvg,
  MAX_SCAN_SVG_BYTES,
  type ScanSessionRecord,
} from './scanSession.js';

const VALID_SVG =
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><path d="M0 0 L10 0 L10 10 Z"/></svg>';

describe('isValidScanToken', () => {
  it('accepts a v4 UUID', () => {
    expect(isValidScanToken('3f2504e0-4f89-41d3-9a0c-0305e82c3301')).toBe(true);
  });

  it('rejects non-UUID tokens', () => {
    expect(isValidScanToken('not-a-token')).toBe(false);
    expect(isValidScanToken('')).toBe(false);
    expect(isValidScanToken(123)).toBe(false);
    expect(isValidScanToken('../../etc/passwd')).toBe(false);
  });
});

describe('validateScanSvg', () => {
  it('accepts a well-formed outline SVG', () => {
    const result = validateScanSvg(VALID_SVG);
    expect(result.valid).toBe(true);
    if (result.valid) expect(result.svg).toBe(VALID_SVG);
  });

  it('accepts an outline whose path carries the name of its tool', () => {
    const named =
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10" data-scan-units="mm">' +
      '<path data-scan-name="Clip onload x javascript 1 href y" d="M 0 0 L 10 0 L 10 10 Z"/></svg>';
    expect(validateScanSvg(named).valid).toBe(true);
  });

  it('trims surrounding whitespace', () => {
    const result = validateScanSvg(`\n  ${VALID_SVG}  \n`);
    expect(result.valid).toBe(true);
    if (result.valid) expect(result.svg).toBe(VALID_SVG);
  });

  it('rejects empty or non-string input', () => {
    expect(validateScanSvg('').valid).toBe(false);
    expect(validateScanSvg('   ').valid).toBe(false);
    expect(validateScanSvg(null).valid).toBe(false);
    expect(validateScanSvg(42).valid).toBe(false);
  });

  it('rejects content that is not an SVG', () => {
    expect(validateScanSvg('<html><body>hi</body></html>').valid).toBe(false);
    expect(validateScanSvg('<svg>no closing tag').valid).toBe(false);
  });

  it('rejects oversize payloads', () => {
    const huge = `<svg>${'x'.repeat(MAX_SCAN_SVG_BYTES)}</svg>`;
    const result = validateScanSvg(huge);
    expect(result.valid).toBe(false);
    if (!result.valid) expect(result.code).toBe('SIZE_LIMIT');
  });

  it('rejects active content (defense-in-depth)', () => {
    const withScript = '<svg xmlns="..."><script>alert(1)</script><path d="M0 0Z"/></svg>';
    const withHandler = '<svg xmlns="..."><path d="M0 0Z" onload="x()"/></svg>';
    const withJsUrl = '<svg xmlns="..."><a href="javascript:x()"/></svg>';
    for (const svg of [withScript, withHandler, withJsUrl]) {
      const result = validateScanSvg(svg);
      expect(result.valid).toBe(false);
      if (!result.valid) expect(result.code).toBe('CONTENT_BLOCKED');
    }
  });

  it('rejects external-reference elements and href attributes', () => {
    const withImage = '<svg xmlns="..."><image href="https://x/y.png"/><path d="M0 0Z"/></svg>';
    const withUse = '<svg xmlns="..."><use xlink:href="#a"/><path d="M0 0Z"/></svg>';
    const withHref = '<svg xmlns="..."><a href="https://x"><path d="M0 0Z"/></a></svg>';
    for (const svg of [withImage, withUse, withHref]) {
      const result = validateScanSvg(svg);
      expect(result.valid).toBe(false);
      if (!result.valid) expect(result.code).toBe('CONTENT_BLOCKED');
    }
  });
});

describe('isScanPhoneStep', () => {
  it('takes the three steps that a phone reports, and nothing else', () => {
    expect(['opened', 'photo', 'review'].every(isScanPhoneStep)).toBe(true);
    // `sent` is the server's own reading, never a report.
    expect(['sent', 'OPENED', '', 0, null, undefined, {}].some(isScanPhoneStep)).toBe(false);
  });
});

describe('isScanSeq', () => {
  it('takes a whole number that a clock in milliseconds can give', () => {
    expect([0, 1, Date.now()].every(isScanSeq)).toBe(true);
    expect([-1, 1.5, NaN, Infinity, 2 ** 60, '7', null, undefined].some(isScanSeq)).toBe(false);
  });
});

describe('shownScanStep', () => {
  const pending: ScanSessionRecord = { status: 'pending', createdAt: 'x' };
  const outline = (seq?: number): ScanSessionRecord => ({
    status: 'ready',
    svg: '<svg/>',
    createdAt: 'x',
    ...(seq === undefined ? {} : { seq }),
  });

  it('gives the newest report while no outline came', () => {
    expect(shownScanStep(pending, scanStepMember('photo', 20))).toBe('photo');
  });

  it('gives nothing for a phone that reported nothing', () => {
    expect(shownScanStep(pending, undefined)).toBeNull();
  });

  it('reads an outline from a phone that reports no steps as sent', () => {
    expect(shownScanStep(outline(), undefined)).toBe('sent');
    expect(shownScanStep(outline(30), undefined)).toBe('sent');
  });

  it('reads an outline as sent while it is newer than every report', () => {
    expect(shownScanStep(outline(30), scanStepMember('review', 20))).toBe('sent');
  });

  it('keeps sent when a report from before the upload lands after it', () => {
    // The network held `review` (20) back until after the upload (30): by number it is still older.
    expect(shownScanStep(outline(30), scanStepMember('review', 20))).toBe('sent');
    expect(shownScanStep(outline(30), scanStepMember('photo', 29))).toBe('sent');
  });

  it('follows the phone into its next scan, with the last outline still there', () => {
    expect(shownScanStep(outline(30), scanStepMember('opened', 31))).toBe('opened');
    expect(shownScanStep(outline(30), scanStepMember('photo', 40))).toBe('photo');
  });

  it('drops a report that it cannot read', () => {
    for (const member of ['', 'photo', ':photo', '20:sent', 'x:photo', '1.5:photo', '-3:photo']) {
      expect(shownScanStep(pending, member)).toBeNull();
      expect(shownScanStep(outline(30), member)).toBe('sent');
    }
  });
});
