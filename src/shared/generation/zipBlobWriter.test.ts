// @vitest-environment node
import { afterEach, describe, expect, it, vi } from 'vitest';
import { strFromU8, strToU8, unzipSync } from 'fflate';
import { ZipBlobWriter } from './zipBlobWriter';

const bytes = (text: string): ArrayBuffer => new Uint8Array(strToU8(text)).buffer;

async function read(blob: Blob): Promise<Record<string, string>> {
  const files = unzipSync(new Uint8Array(await blob.arrayBuffer()));
  return Object.fromEntries(Object.entries(files).map(([path, data]) => [path, strFromU8(data)]));
}

describe('ZipBlobWriter', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('writes files that were added at the same time', async () => {
    const files = Object.fromEntries(
      Array.from({ length: 12 }, (_, i) => [`bins/${i}.stl`, `solid ${i} `.repeat(i * 500)])
    );
    const writer = new ZipBlobWriter();
    await Promise.all(Object.entries(files).map(([path, text]) => writer.add(path, bytes(text))));
    const zip = writer.finish();
    expect(writer.fileCount).toBe(12);
    expect(zip.type).toBe('application/zip');
    expect(await read(zip)).toEqual(files);
  });

  it('says the same in both headers of a file, or 7-Zip reports an error', async () => {
    const writer = new ZipBlobWriter();
    const paths = ['a.stl', 'Schrauben größer/ネジ.stl'];
    for (const path of paths) await writer.add(path, bytes(path.repeat(50)));
    const zip = new DataView(await writer.finish().arrayBuffer());
    let at = zip.getUint32(zip.byteLength - 6, true);
    for (const path of paths) {
      expect(zip.getUint32(at, true)).toBe(0x02014b50);
      const local = zip.getUint32(at + 42, true);
      expect(zip.getUint32(local, true)).toBe(0x04034b50);
      // Version, flags, method, time, date, checksum, both sizes and the name's length.
      for (let i = 0; i < 24; i++) {
        expect(zip.getUint8(at + 6 + i), `byte ${i} of ${path}`).toBe(zip.getUint8(local + 4 + i));
      }
      at += 46 + zip.getUint16(at + 28, true);
    }
    expect(Object.keys(await read(new Blob([zip])))).toEqual(paths);
  });

  it('packs the files, also in a browser that cannot compress them itself', async () => {
    const text = 'facet normal 0 0 1 '.repeat(5000);
    const refuses = vi.fn(function refuse(format: string) {
      throw new TypeError(`Unsupported compression format: ${format}`);
    });
    for (const native of [CompressionStream, refuses, undefined]) {
      vi.stubGlobal('CompressionStream', native);
      const writer = new ZipBlobWriter();
      await writer.add('a.stl', bytes(text));
      const zip = writer.finish();
      expect(zip.size).toBeLessThan(text.length / 10);
      expect(await read(zip)).toEqual({ 'a.stl': text });
    }
  });
});
