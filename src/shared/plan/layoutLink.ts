import { deflateSync, strToU8 } from 'fflate';
import { err, isOk, ok } from '@/core/result';
import type { Result } from '@/core/result';
import { MAX_INFLATED_BYTES, canInflate, fromBase64Url, inflateRaw, toBase64Url } from './planLink';

/** The newest link version that this app reads. */
export const LAYOUT_LINK_VERSION = 1;
export const LAYOUT_LINK_MAX_CHARS = 8192;
export const LAYOUT_HASH_PREFIX = '#layout=';

export interface LayoutTooLarge {
  readonly kind: 'too-large';
  readonly chars: number;
}

export type LayoutLinkError =
  | { readonly kind: 'malformed' }
  | { readonly kind: 'unsupported' }
  | { readonly kind: 'newer-version'; readonly version: number };

/**
 * A link carries a layout file: the app opens it with the checks of a file
 * import, so a link has no rules of its own to keep in step.
 */
export function encodeLayoutLink(layout: object): Result<string, LayoutTooLarge> {
  const bytes = strToU8(JSON.stringify(layout));
  const encoded = `v${LAYOUT_LINK_VERSION}.${toBase64Url(deflateSync(bytes))}`;
  // Text that repeats can deflate under the character limit and still pass
  // what the decoder agrees to inflate.
  return encoded.length > LAYOUT_LINK_MAX_CHARS || bytes.byteLength > MAX_INFLATED_BYTES
    ? err({ kind: 'too-large', chars: encoded.length })
    : ok(encoded);
}

export function layoutLinkUrl(origin: string, layout: object): Result<string, LayoutTooLarge> {
  const encoded = encodeLayoutLink(layout);
  return isOk(encoded) ? ok(`${origin}/${LAYOUT_HASH_PREFIX}${encoded.value}`) : encoded;
}

/** The layout file JSON in a link. The file import validates what it holds. */
export async function decodeLayoutLink(value: string): Promise<Result<string, LayoutLinkError>> {
  if (value.length > LAYOUT_LINK_MAX_CHARS) return err({ kind: 'malformed' });
  const match = /^v(\d+)\.([A-Za-z0-9_-]+)$/.exec(value);
  if (match === null) return err({ kind: 'malformed' });
  const version = Number(match[1]);
  if (version > LAYOUT_LINK_VERSION) return err({ kind: 'newer-version', version });
  if (!canInflate()) return err({ kind: 'unsupported' });
  try {
    return ok(await inflateRaw(fromBase64Url(match[2])));
  } catch {
    return err({ kind: 'malformed' });
  }
}
