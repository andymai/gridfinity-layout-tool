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

  it('packs the files, also in a browser without CompressionStream', async () => {
    const text = 'facet normal 0 0 1 '.repeat(5000);
    for (const native of [true, false]) {
      if (!native) vi.stubGlobal('CompressionStream', undefined);
      const writer = new ZipBlobWriter();
      await writer.add('a.stl', bytes(text));
      const zip = writer.finish();
      expect(zip.size).toBeLessThan(text.length / 10);
      expect(await read(zip)).toEqual({ 'a.stl': text });
    }
  });
});
