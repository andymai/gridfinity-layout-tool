import { createHash, randomUUID } from 'node:crypto';
import type { BinFileFormat } from './binFiles/index.js';
import { binFilesLinkKey } from './redisKeys.js';
import { getRedis } from './rateLimit.js';
import { getBaseUrl } from './shared.js';

export const BIN_FILES_LINK_TTL_SECONDS = 24 * 60 * 60;
export const BIN_FILES_DEFAULT_DAILY_CAP = 300;

/** A bin from its design file, or a baseplate or the whole layout export from a layout file. */
export type BinFilesKind = 'bin' | 'baseplate' | 'layout';

export interface BinFilesLinkRecord {
  /** The design file JSON, or for a baseplate or a layout the layout file JSON. */
  readonly design: string;
  readonly format: BinFileFormat;
  readonly kind: BinFilesKind;
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

export function isBinFilesLinkId(id: unknown): id is string {
  return typeof id === 'string' && UUID_RE.test(id);
}

// The MCP functions make links, and a value import of the bundle would load the
// kernel into each of them. The key type keeps this list equal to the bundle's.
const FORMATS: Record<BinFileFormat, true> = { stl: true, '3mf': true, step: true };

export function isBinFileFormat(format: unknown): format is BinFileFormat {
  return typeof format === 'string' && Object.hasOwn(FORMATS, format);
}

/**
 * A link that makes the design's print file on its first GET, valid for 24
 * hours. Throws without Redis, which holds the design behind the link.
 */
export async function createBinFilesLink(
  designFile: string | object,
  format: BinFileFormat,
  kind: BinFilesKind = 'bin'
): Promise<string> {
  const redis = getRedis();
  if (!redis) throw new Error('Bin-files links need Redis.');
  const id = randomUUID();
  const record: BinFilesLinkRecord = {
    design: typeof designFile === 'string' ? designFile : JSON.stringify(designFile),
    format,
    kind,
  };
  await redis.set(binFilesLinkKey(id), JSON.stringify(record), 'EX', BIN_FILES_LINK_TTL_SECONDS);
  return `${getBaseUrl()}/api/bin-files/${id}`;
}

export function parseBinFilesLinkRecord(raw: string): BinFilesLinkRecord | null {
  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch {
    return null;
  }
  if (typeof value !== 'object' || value === null) return null;
  const { design, format, kind = 'bin' } = value as Record<string, unknown>;
  if (kind !== 'bin' && kind !== 'baseplate' && kind !== 'layout') return null;
  return typeof design === 'string' && isBinFileFormat(format) ? { design, format, kind } : null;
}

/**
 * The Blob folder of a design's file. The app version is in the hash, so a
 * release that changes the geometry makes the file again.
 */
export function binFilesFolder(record: BinFilesLinkRecord, appVersion: string): string {
  const hash = createHash('sha256')
    .update(record.design)
    .update('\0')
    .update(record.format)
    .update('\0')
    .update(record.kind)
    .update('\0')
    .update(appVersion)
    .digest('hex');
  return `bin-files/${hash}/`;
}
