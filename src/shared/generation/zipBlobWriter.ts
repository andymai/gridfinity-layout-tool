import { deflateSync, Zip, ZipPassThrough } from 'fflate';

const DEFLATE = 8;
/** fflate writes no ZIP64 records, so an archive past this offset would not open. */
const MAX_ZIP_BYTES = 0xffff_ffff;

/** A file whose packed bytes are ready. fflate reads the raw ones for the checksum and the size. */
class PackedFile extends ZipPassThrough {
  override compression = DEFLATE;
  private readonly packed: Uint8Array<ArrayBuffer>;

  constructor(path: string, packed: Uint8Array<ArrayBuffer>) {
    super(path);
    this.packed = packed;
  }

  protected override process(_raw: Uint8Array, final: boolean): void {
    this.ondata(null, this.packed, final);
  }
}

async function deflate(raw: Uint8Array<ArrayBuffer>): Promise<Uint8Array<ArrayBuffer>> {
  if (typeof CompressionStream === 'undefined') return new Uint8Array(deflateSync(raw));
  const packed = new Blob([raw]).stream().pipeThrough(new CompressionStream('deflate-raw'));
  return new Uint8Array(await new Response(packed).arrayBuffer());
}

/**
 * Builds a ZIP file by file. Each finished file becomes a blob, which the
 * browser can keep on disk, so a large archive does not have to fit in memory
 * as `packageFilesAsZip` needs it to.
 *
 * Files can be added at the same time. The caller keeps the paths unique.
 */
export class ZipBlobWriter {
  private readonly parts: Blob[] = [];
  private chunks: Uint8Array<ArrayBuffer>[] = [];
  private bytes = 0;
  private files = 0;
  private readonly zip = new Zip((error, chunk) => {
    if (error) throw error;
    this.chunks.push(new Uint8Array(chunk));
    this.bytes += chunk.length;
  });

  get fileCount(): number {
    return this.files;
  }

  async add(path: string, data: ArrayBuffer): Promise<void> {
    const raw = new Uint8Array(data);
    const packed = await deflate(raw);
    if (this.bytes + packed.length > MAX_ZIP_BYTES) throw new Error('The ZIP file is too large');
    const file = new PackedFile(path, packed);
    this.zip.add(file);
    file.push(raw, true);
    this.flush();
    this.files++;
  }

  finish(): Blob {
    this.zip.end();
    this.flush();
    return new Blob(this.parts, { type: 'application/zip' });
  }

  private flush(): void {
    this.parts.push(new Blob(this.chunks));
    this.chunks = [];
  }
}
