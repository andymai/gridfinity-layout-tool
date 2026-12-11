/**
 * Pure helpers for the phone-scan handoff.
 *
 * The desktop creates a short-lived session; the phone uploads a traced SVG
 * outline against the session token; the desktop polls and picks it up. Token
 * validation and SVG validation live here (pure, testable); the route handlers
 * stay thin.
 */

import { ErrorCode } from './shared.js';

/** How long a pending handoff lives before expiring (10 minutes). */
export const SCAN_SESSION_TTL_SECONDS = 600;

/**
 * A scan that an assistant opens through the MCP server: time to lay out the
 * tools, take the photos and review them. Each upload adds a photo, up to the
 * most, and none replaces another. `PHOTO_SCAN_LIMITS` of the agent contract
 * holds the same numbers.
 */
export const ASSISTANT_SCAN_TTL_SECONDS = 1800;
export const ASSISTANT_SCAN_PHOTOS = 8;

/** Outlines are a few KB; cap generously to reject anything that isn't one. */
export const MAX_SCAN_SVG_BYTES = 512 * 1024;

export type ScanSessionStatus = 'pending' | 'ready';

export interface ScanSessionRecord {
  readonly status: ScanSessionStatus;
  readonly svg?: string;
  readonly createdAt: string;
  /** The upload's place among the phone's reports; none from a phone that reports no steps. */
  readonly seq?: number;
  /** A scan for an assistant: its photos are a list apart from the record. */
  readonly assistant?: true;
}

/** One photo of a scan for an assistant, as its list keeps it. */
export interface AssistantScanPhoto {
  readonly svg: string;
  readonly seq?: number;
}

/** What the phone reports while it works: the page is open, a photo is in, the trace is on screen. */
export const SCAN_PHONE_STEPS = ['opened', 'photo', 'review'] as const;
export type ScanPhoneStep = (typeof SCAN_PHONE_STEPS)[number];

export function isScanPhoneStep(step: unknown): step is ScanPhoneStep {
  return typeof step === 'string' && (SCAN_PHONE_STEPS as readonly string[]).includes(step);
}

/**
 * The place of a report or an upload in the phone's own order of events: its
 * clock in milliseconds, which only grows. The server orders by this number,
 * not by arrival, so a report that the network held back cannot pass a newer
 * one or undo an upload.
 */
export function isScanSeq(seq: unknown): seq is number {
  return typeof seq === 'number' && Number.isSafeInteger(seq) && seq >= 0;
}

/** A report as a member of the session's sorted set, which its number scores. */
export function scanStepMember(step: ScanPhoneStep, seq: number): string {
  return `${seq}:${step}`;
}

function parseStepMember(
  member: string | undefined
): { readonly step: ScanPhoneStep; readonly seq: number } | null {
  if (!member) return null;
  const at = member.indexOf(':');
  const seq = Number(member.slice(0, at));
  const step = member.slice(at + 1);
  return at > 0 && isScanSeq(seq) && isScanPhoneStep(step) ? { step, seq } : null;
}

/**
 * The step to show the computer: the phone's newest report, or `sent` when the
 * outlines are newer than it. Null when the phone reported nothing, as a phone
 * on an older build does, and no outline came.
 */
export function shownScanStep(
  record: ScanSessionRecord,
  newestReport: string | undefined
): ScanPhoneStep | 'sent' | null {
  const reported = parseStepMember(newestReport);
  if (record.status === 'ready') {
    if (!reported) return 'sent';
    if (record.seq !== undefined && record.seq > reported.seq) return 'sent';
  }
  return reported?.step ?? null;
}

/** Whether the stored record is a scan that an assistant opened. A record that does not parse is not one. */
export function isAssistantScan(stored: string): boolean {
  try {
    return (JSON.parse(stored) as Partial<ScanSessionRecord> | null)?.assistant === true;
  } catch {
    return false;
  }
}

/** Tokens are `crypto.randomUUID()` (v4) — matches the `/scan/:token` rewrite. */
const TOKEN_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function isValidScanToken(token: unknown): token is string {
  return typeof token === 'string' && TOKEN_RE.test(token);
}

export type ScanSvgValidation =
  | { readonly valid: true; readonly svg: string }
  | { readonly valid: false; readonly code: string; readonly error: string };

/**
 * Validate an uploaded traced outline before it is stored for pickup.
 *
 * SECURITY INVARIANT: the uploaded SVG is never injected into a live DOM. It is
 * only ever (a) previewed via an `<img>` data-URL — SVG-in-`<img>` runs in the
 * browser's secure static mode (no scripts, no external fetches), and (b) parsed
 * with DOMParser to read geometric attributes (never `innerHTML`/append). That
 * render path is the real guarantee. The regex checks below are best-effort
 * defense-in-depth (a regex can't fully parse SVG) and a fast reject for junk —
 * do NOT weaken the inert render path on the assumption this sanitizes.
 */
export function validateScanSvg(input: unknown): ScanSvgValidation {
  if (typeof input !== 'string' || input.trim().length === 0) {
    return { valid: false, code: ErrorCode.VALIDATION_ERROR, error: 'Missing SVG outline' };
  }

  const svg = input.trim();

  if (Buffer.byteLength(svg, 'utf8') > MAX_SCAN_SVG_BYTES) {
    return { valid: false, code: ErrorCode.SIZE_LIMIT, error: 'Outline is too large' };
  }

  if (!/<svg[\s>]/i.test(svg) || !/<\/svg>/i.test(svg)) {
    return { valid: false, code: ErrorCode.VALIDATION_ERROR, error: 'Not a valid SVG outline' };
  }

  if (/<script\b/i.test(svg) || /\son\w+\s*=/i.test(svg) || /javascript:/i.test(svg)) {
    return {
      valid: false,
      code: ErrorCode.CONTENT_BLOCKED,
      error: 'Outline contains disallowed content',
    };
  }

  // A cutout outline is paths/shapes only. Reject external-reference elements
  // and href attributes (`<image>`, `<use>`, `href`/`xlink:href`) so a crafted
  // upload can't make the desktop fetch external resources when previewing.
  if (/<(?:image|use|foreignObject)\b/i.test(svg) || /\b(?:xlink:)?href\s*=/i.test(svg)) {
    return {
      valid: false,
      code: ErrorCode.CONTENT_BLOCKED,
      error: 'Outline contains disallowed elements',
    };
  }

  return { valid: true, svg };
}
