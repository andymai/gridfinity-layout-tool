import { deflateSync, strToU8 } from 'fflate';
import { plainChangeSetSchema } from '@/core/cqrs/changeSet/schema';
import type { ChangeSet } from '@/core/cqrs/changeSet/schema';
import { err, isOk, ok } from '@/core/result';
import type { Result } from '@/core/result';
import {
  MAX_INFLATED_BYTES,
  canInflate,
  fromBase64Url,
  inflateRaw,
  toBase64Url,
} from '@/shared/plan/planLink';
import { CHANGES_HASH_PREFIX } from './changeLinkFragment';

/** The newest change link that this app reads. */
export const CHANGE_LINK_VERSION = 1;
/** Longest encoded set, far below what browsers and chat apps cut from a link. */
export const CHANGE_LINK_MAX_CHARS = 16_384;

export type ChangeLinkError =
  | { readonly kind: 'malformed' }
  | { readonly kind: 'unsupported' }
  | { readonly kind: 'newer-version'; readonly version: number }
  | { readonly kind: 'invalid'; readonly issues: readonly string[] }
  | { readonly kind: 'too-large' };

/**
 * A change set as a link fragment, `v1.<deflate, base64url>`: Ask AI on the
 * docs hands a previewed set to the app, which shows it on the layout as it
 * is there before the reader applies it.
 */
export function encodeChangeLink(changeSet: ChangeSet): Result<string, ChangeLinkError> {
  const json = strToU8(JSON.stringify(changeSet));
  // The app stops inflating past this size, so a link must stay under it too.
  if (json.byteLength > MAX_INFLATED_BYTES) return err({ kind: 'too-large' });
  const encoded = `v${CHANGE_LINK_VERSION}.${toBase64Url(deflateSync(json))}`;
  return encoded.length > CHANGE_LINK_MAX_CHARS ? err({ kind: 'too-large' }) : ok(encoded);
}

export function changeLinkUrl(
  origin: string,
  changeSet: ChangeSet
): Result<string, ChangeLinkError> {
  const encoded = encodeChangeLink(changeSet);
  return isOk(encoded) ? ok(`${origin}/${CHANGES_HASH_PREFIX}${encoded.value}`) : encoded;
}

export async function decodeChangeLink(value: string): Promise<Result<ChangeSet, ChangeLinkError>> {
  if (value.length > CHANGE_LINK_MAX_CHARS) return err({ kind: 'malformed' });
  const match = /^v(\d+)\.([A-Za-z0-9_-]+)$/.exec(value);
  if (match === null) return err({ kind: 'malformed' });
  const version = Number(match[1]);
  if (version > CHANGE_LINK_VERSION) return err({ kind: 'newer-version', version });
  if (!canInflate()) return err({ kind: 'unsupported' });
  let json: unknown;
  try {
    json = JSON.parse(await inflateRaw(fromBase64Url(match[2])));
  } catch {
    return err({ kind: 'malformed' });
  }
  const parsed = plainChangeSetSchema.safeParse(json);
  if (!parsed.success) {
    return err({ kind: 'invalid', issues: parsed.error.issues.map((issue) => issue.message) });
  }
  return ok(parsed.data);
}
