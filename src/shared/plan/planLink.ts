import { deflateSync, strToU8 } from 'fflate';
import { err, isOk, ok } from '@/core/result';
import type { Result } from '@/core/result';
import type { PlanArrangement } from './buildPlanLayout';
import { planInput } from './planInput';
import type { PlanInput } from './planInput';

/**
 * The newest link version that this app reads. A link opens with the
 * placement of its own version, as the answer that gave it drew: largest
 * first before v3, and zones without gathered free space at v3. A plan writes
 * v8 only when a bin sets `stackingLip`, v7 only when a bin sets `turn`, v6
 * only when it names a print bed and v5 only when a bin names a design, so an
 * older app asks for an update instead of refusing the field, and every other
 * plan still opens there.
 */
export const PLAN_LINK_VERSION = 8;
const PLAN_LINK_VERSION_TURN = 7;
const PLAN_LINK_VERSION_BED = 6;
const PLAN_LINK_VERSION_DESIGNS = 5;
const PLAN_LINK_VERSION_PLAIN = 4;
/** Longest encoded plan, so a link stays far below what browsers and chat apps cut. */
export const PLAN_LINK_MAX_CHARS = 6144;
export const PLAN_HASH_PREFIX = '#plan=';

export type PlanLinkError =
  | { readonly kind: 'malformed' }
  | { readonly kind: 'unsupported' }
  | { readonly kind: 'newer-version'; readonly version: number }
  | { readonly kind: 'invalid'; readonly issues: readonly string[] };

export function toBase64Url(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function fromBase64Url(text: string): Uint8Array<ArrayBuffer> {
  const binary = atob(text.replace(/-/g, '+').replace(/_/g, '/'));
  return Uint8Array.from(binary, (char) => char.charCodeAt(0));
}

export interface PlanTooLarge {
  readonly kind: 'too-large';
  readonly chars: number;
}

export interface DecodedPlanLink {
  readonly input: PlanInput;
  readonly arrangement: PlanArrangement;
}

export function encodePlanLink(input: PlanInput): Result<string, PlanTooLarge> {
  const version = input.bins.some((bin) => bin.stackingLip !== undefined)
    ? PLAN_LINK_VERSION
    : input.bins.some((bin) => bin.turn !== undefined)
      ? PLAN_LINK_VERSION_TURN
      : input.bed !== undefined
        ? PLAN_LINK_VERSION_BED
        : input.bins.some((bin) => bin.design !== undefined)
          ? PLAN_LINK_VERSION_DESIGNS
          : PLAN_LINK_VERSION_PLAIN;
  const encoded = `v${version}.${toBase64Url(deflateSync(strToU8(JSON.stringify(input))))}`;
  return encoded.length > PLAN_LINK_MAX_CHARS
    ? err({ kind: 'too-large', chars: encoded.length })
    : ok(encoded);
}

export function planLinkUrl(origin: string, input: PlanInput): Result<string, PlanTooLarge> {
  const encoded = encodePlanLink(input);
  return isOk(encoded) ? ok(`${origin}/${PLAN_HASH_PREFIX}${encoded.value}`) : encoded;
}

// Safari before 16.4 and Chrome before 103 lack it; such a browser is told to
// update rather than that the link is damaged.
export function canInflate(): boolean {
  try {
    new DecompressionStream('deflate-raw');
    return true;
  } catch {
    return false;
  }
}

// The largest valid plan, 60 bins with full labels and item lists, inflates to
// about 70 KB. A link is input from anyone, so inflating stops past this cap
// rather than let a small crafted link expand without limit.
export const MAX_INFLATED_BYTES = 256 * 1024;

// The browser's own inflate, not fflate's: fflate sits in the startup bundle for
// its zip export, and any fflate function used anywhere stays in that file.
export async function inflateRaw(bytes: Uint8Array<ArrayBuffer>): Promise<string> {
  const body = new Response(bytes).body;
  if (body === null) throw new Error('No data');
  const reader = body.pipeThrough(new DecompressionStream('deflate-raw')).getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > MAX_INFLATED_BYTES) {
      await reader.cancel();
      throw new Error('The plan is too large');
    }
    chunks.push(value);
  }
  const joined = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    joined.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return new TextDecoder().decode(joined);
}

export async function decodePlanLink(
  value: string
): Promise<Result<DecodedPlanLink, PlanLinkError>> {
  if (value.length > PLAN_LINK_MAX_CHARS) return err({ kind: 'malformed' });
  const match = /^v(\d+)\.([A-Za-z0-9_-]+)$/.exec(value);
  if (match === null) return err({ kind: 'malformed' });
  const version = Number(match[1]);
  if (version > PLAN_LINK_VERSION) return err({ kind: 'newer-version', version });
  if (!canInflate()) return err({ kind: 'unsupported' });
  let json: unknown;
  try {
    json = JSON.parse(await inflateRaw(fromBase64Url(match[2])));
  } catch {
    return err({ kind: 'malformed' });
  }
  const parsed = planInput.safeParse(json);
  if (!parsed.success) {
    return err({ kind: 'invalid', issues: parsed.error.issues.map((issue) => issue.message) });
  }
  const arrangement = version < 3 ? 'largest-first' : version === 3 ? 'zones-v3' : 'zones';
  return ok({ input: parsed.data, arrangement });
}
