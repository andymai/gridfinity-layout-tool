import { deflateSync, strToU8 } from 'fflate';
import { err, isOk, ok } from '@/core/result';
import type { Result } from '@/core/result';
import { MAX_INFLATED_BYTES, canInflate, fromBase64Url, inflateRaw, toBase64Url } from './planLink';

/** The newest link version that this app reads. */
export const DESIGN_LINK_VERSION = 1;
export const DESIGN_LINK_MAX_CHARS = 8192;
export const DESIGN_HASH_PREFIX = '#design=';

export interface LinkedDesign {
  readonly name: string;
  /** The design's full settings, as a design file holds them. */
  readonly params: object;
}

export interface DesignTooLarge {
  readonly kind: 'too-large';
  readonly chars: number;
}

export type DesignLinkError =
  | { readonly kind: 'malformed' }
  | { readonly kind: 'unsupported' }
  | { readonly kind: 'newer-version'; readonly version: number };

/**
 * A link carries a design file: the designer opens it with the checks and the
 * migrations of a file import, so a link has no rules of its own to keep in step.
 */
export function encodeDesignLink(design: LinkedDesign): Result<string, DesignTooLarge> {
  const file = {
    type: 'gridfinity-bin-design',
    version: '1.0',
    name: design.name,
    params: design.params,
  };
  const bytes = strToU8(JSON.stringify(file));
  const encoded = `v${DESIGN_LINK_VERSION}.${toBase64Url(deflateSync(bytes))}`;
  // Text that repeats can deflate under the character limit and still pass
  // what the decoder agrees to inflate.
  return encoded.length > DESIGN_LINK_MAX_CHARS || bytes.byteLength > MAX_INFLATED_BYTES
    ? err({ kind: 'too-large', chars: encoded.length })
    : ok(encoded);
}

export function designLinkUrl(
  origin: string,
  design: LinkedDesign
): Result<string, DesignTooLarge> {
  const encoded = encodeDesignLink(design);
  return isOk(encoded) ? ok(`${origin}/designer${DESIGN_HASH_PREFIX}${encoded.value}`) : encoded;
}

/** The design file JSON in a link. The file import validates what it holds. */
export async function decodeDesignLink(value: string): Promise<Result<string, DesignLinkError>> {
  if (value.length > DESIGN_LINK_MAX_CHARS) return err({ kind: 'malformed' });
  const match = /^v(\d+)\.([A-Za-z0-9_-]+)$/.exec(value);
  if (match === null) return err({ kind: 'malformed' });
  const version = Number(match[1]);
  if (version > DESIGN_LINK_VERSION) return err({ kind: 'newer-version', version });
  if (!canInflate()) return err({ kind: 'unsupported' });
  try {
    return ok(await inflateRaw(fromBase64Url(match[2])));
  } catch {
    return err({ kind: 'malformed' });
  }
}
