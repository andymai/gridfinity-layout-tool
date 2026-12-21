import { deflateSync } from 'fflate';
import { crc32 } from '@/shared/utils/crc32';

const LOCAL_HEADER = 0x04034b50;
const CENTRAL_HEADER = 0x02014b50;
const END_OF_CENTRAL_DIRECTORY = 0x06054b50;
const VERSION = 20;
const UTF8_NAMES = 0x0800;
const DEFLATE = 8;
/** Past these an archive needs ZIP64 records, which this does not write. */
const MAX_BYTES = 0xffff_ffff;
const MAX_FILES = 0xffff;

type Field = readonly [bytes: 2 | 4, value: number];

function record(fields: readonly Field[], ...tail: Uint8Array[]): Uint8Array<ArrayBuffer> {
  const length = fields.reduce((sum, [bytes]) => sum + bytes, 0);
  const out = new Uint8Array(tail.reduce((sum, part) => sum + part.length, length));
  const view = new DataView(out.buffer);
  let at = 0;
  for (const [bytes, value] of fields) {
    if (bytes === 2) view.setUint16(at, value, true);
    else view.setUint32(at, value, true);
    at += bytes;
  }
  for (const part of tail) {
    out.set(part, at);
    at += part.length;
  }
  return out;
}

/** Null in a browser without it. Some have the class and refuse this format. */
function deflateStream(): CompressionStream | null {
  try {
    return new CompressionStream('deflate-raw');
  } catch {
    return null;
  }
}

async function deflate(raw: Uint8Array<ArrayBuffer>): Promise<Uint8Array<ArrayBuffer>> {
  const stream = deflateStream();
  if (stream === null) return new Uint8Array(deflateSync(raw));
  const packed = new Blob([raw]).stream().pipeThrough(stream);
  return new Uint8Array(await new Response(packed).arrayBuffer());
}

/**
 * Builds a ZIP file by file. Each finished file becomes a blob, which the
 * browser can keep on disk, so a large archive does not have to fit in memory
 * as `packageFilesAsZip` needs it to.
 *
 * fflate's own streaming writer puts the sizes after the data and flags that in
 * one of the two headers only, which 7-Zip reports as an error. Here the sizes
 * are known first, so both headers carry them.
 *
 * Files can be added at the same time. The caller keeps the paths unique.
 */
export class ZipBlobWriter {
  private readonly parts: Blob[] = [];
  private readonly directory: Uint8Array<ArrayBuffer>[] = [];
  private bytes = 0;
  private readonly stamp: readonly Field[];

  constructor(now: Date = new Date()) {
    const time = (now.getHours() << 11) | (now.getMinutes() << 5) | (now.getSeconds() >> 1);
    const date = ((now.getFullYear() - 1980) << 9) | ((now.getMonth() + 1) << 5) | now.getDate();
    this.stamp = [
      [2, time],
      [2, date],
    ];
  }

  get fileCount(): number {
    return this.directory.length;
  }

  async add(path: string, data: ArrayBuffer): Promise<void> {
    const raw = new Uint8Array(data);
    const packed = await deflate(raw);
    const name = new TextEncoder().encode(path);
    const shared: readonly Field[] = [
      [2, VERSION],
      [2, UTF8_NAMES],
      [2, DEFLATE],
      ...this.stamp,
      [4, crc32(raw)],
      [4, packed.length],
      [4, raw.length],
      [2, name.length],
      [2, 0],
    ];
    const header = record([[4, LOCAL_HEADER], ...shared], name);
    const end = this.bytes + header.length + packed.length;
    if (end > MAX_BYTES || this.fileCount === MAX_FILES) {
      throw new Error('The ZIP file is too large');
    }
    this.directory.push(
      record(
        [
          [4, CENTRAL_HEADER],
          [2, VERSION],
          ...shared,
          [2, 0], // comment length
          [2, 0], // disk
          [2, 0], // internal attributes
          [4, 0], // external attributes
          [4, this.bytes],
        ],
        name
      )
    );
    this.parts.push(new Blob([header, packed]));
    this.bytes = end;
  }

  finish(): Blob {
    const size = this.directory.reduce((sum, { length }) => sum + length, 0);
    const end = record([
      [4, END_OF_CENTRAL_DIRECTORY],
      [2, 0],
      [2, 0],
      [2, this.fileCount],
      [2, this.fileCount],
      [4, size],
      [4, this.bytes],
      [2, 0],
    ]);
    return new Blob([...this.parts, ...this.directory, end], { type: 'application/zip' });
  }
}
