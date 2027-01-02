import { deflateSync, strToU8 } from 'fflate';
import { err, isOk, ok } from '@/core/result';
import type { Result } from '@/core/result';
import { MAX_INFLATED_BYTES, canInflate, fromBase64Url, inflateRaw, toBase64Url } from './planLink';

/** The newest link version that this app reads. */
export const DESIGN_LINK_VERSION = 3;
const DESIGN_LINK_VERSION_SETS = 2;
export const DESIGN_LINK_MAX_CHARS = 8192;
export const DESIGN_HASH_PREFIX = '#design=';
export const DESIGN_EXPORT_PARAM = 'export';
export const DESIGN_EXPORT_FORMATS = ['stl', '3mf', 'step'] as const;
export type DesignExportFormat = (typeof DESIGN_EXPORT_FORMATS)[number];
const DESIGN_FROM_PARAM = 'from';
export type DesignLinkFrom = 'phone' | 'other';

export interface LinkedDesign {
  readonly name: string;
  /** The design's full settings, as a design file holds them. */
  readonly params: object;
  /**
   * The places of the tool sets that `params` holds as recipes only, from
   * `compactToolSets`. The reader of the link builds their parts again.
   */
  readonly toolSets?: readonly object[];
}

export interface DesignTooLarge {
  readonly kind: 'too-large';
  readonly chars: number;
}

export interface DesignLinkNotLoaded {
  readonly kind: 'not-loaded';
  readonly cause: unknown;
}

export type DesignLinkError =
  | { readonly kind: 'malformed' }
  | { readonly kind: 'unsupported' }
  | DesignLinkNotLoaded
  | { readonly kind: 'newer-version'; readonly version: number };

/**
 * A link carries a design file: the designer opens it with the checks and the
 * migrations of a file import, so a link has no rules of its own to keep in step.
 */
export function encodeDesignLink(design: LinkedDesign): Result<string, DesignTooLarge> {
  const bytes = strToU8(designFileJson(design));
  // A reader of version 1 would open a version 2 design with no tool pockets.
  const setsVersion = hasMeasuredWidths(design.params)
    ? DESIGN_LINK_VERSION
    : DESIGN_LINK_VERSION_SETS;
  const version = design.toolSets === undefined ? 1 : setsVersion;
  const encoded = `v${version}.${toBase64Url(deflateSync(bytes))}`;
  // Text that repeats can deflate under the character limit and still pass
  // what the decoder agrees to inflate.
  return encoded.length > DESIGN_LINK_MAX_CHARS || bytes.byteLength > MAX_INFLATED_BYTES
    ? err({ kind: 'too-large', chars: encoded.length })
    : ok(encoded);
}

function hasMeasuredWidths(params: { readonly cutoutToolSets?: unknown }): boolean {
  return Object.values(params.cutoutToolSets ?? {}).some(
    (recipe: { readonly diametersMm?: unknown } | null) => recipe?.diametersMm !== undefined
  );
}

/** The design file of a design, as a link and a file import read it. */
export function designFileJson(design: LinkedDesign): string {
  return JSON.stringify({
    type: 'gridfinity-bin-design',
    version: '1.0',
    name: design.name,
    params: design.params,
    ...(design.toolSets === undefined ? {} : { toolSets: design.toolSets }),
  });
}

export function designLinkUrl(
  origin: string,
  design: LinkedDesign,
  exportFormat?: DesignExportFormat,
  from?: 'phone'
): Result<string, DesignTooLarge> {
  const encoded = encodeDesignLink(design);
  if (!isOk(encoded)) return encoded;
  const url = new URL('/designer', origin);
  if (exportFormat !== undefined) url.searchParams.set(DESIGN_EXPORT_PARAM, exportFormat);
  if (from !== undefined) url.searchParams.set(DESIGN_FROM_PARAM, from);
  url.hash = `${DESIGN_HASH_PREFIX}${encoded.value}`;
  return ok(url.href);
}

export function designLinkFrom(search: string): DesignLinkFrom {
  return new URLSearchParams(search).get(DESIGN_FROM_PARAM) === 'phone' ? 'phone' : 'other';
}

export function designExportFormat(search: string): DesignExportFormat | null {
  const asked = new URLSearchParams(search).get(DESIGN_EXPORT_PARAM);
  return DESIGN_EXPORT_FORMATS.find((format) => format === asked) ?? null;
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
    const json = await inflateRaw(fromBase64Url(match[2]));
    return version < 2 ? ok(json) : await withToolSets(json);
  } catch {
    return err({ kind: 'malformed' });
  }
}

// The tool set generator and its catalog load only for a link that needs them.
async function withToolSets(json: string): Promise<Result<string, DesignLinkError>> {
  const file: unknown = JSON.parse(json);
  if (typeof file !== 'object' || file === null) return err({ kind: 'malformed' });
  const { toolSets, ...rest } = file as Record<string, unknown>;
  if (toolSets === undefined) return ok(json);
  const expand = await import('@/shared/toolSets/linkedSets')
    .then(({ expandLinkedSets }) => ok(expandLinkedSets))
    .catch((cause: unknown) => err({ kind: 'not-loaded' as const, cause }));
  if (!isOk(expand)) return expand;
  const params = expand.value(rest.params, toolSets);
  if (params === null) return err({ kind: 'malformed' });
  const whole = JSON.stringify({ ...rest, params });
  return strToU8(whole).byteLength > MAX_INFLATED_BYTES ? err({ kind: 'malformed' }) : ok(whole);
}
