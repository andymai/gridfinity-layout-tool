import { createHash } from 'node:crypto';
import { describe, it, expect, beforeEach, vi } from 'vitest';
import type * as VercelBlobModule from '@vercel/blob';

const mockPut = vi.fn();
const mockHead = vi.fn();
const mockDel = vi.fn();
const mockList = vi.fn();

// Use the real BlobNotFoundError class so `instanceof` checks behave the
// same as in production. Only the SDK functions are mocked.
vi.mock('@vercel/blob', async () => {
  const actual = await vi.importActual<typeof VercelBlobModule>('@vercel/blob');
  return {
    ...actual,
    put: (...args: unknown[]) => mockPut(...args),
    head: (...args: unknown[]) => mockHead(...args),
    del: (...args: unknown[]) => mockDel(...args),
    list: (...args: unknown[]) => mockList(...args),
  };
});

const mockWait = vi.fn(async (_ms: number, _value: unknown, _options: object) => undefined);
vi.mock('node:timers/promises', () => ({
  setTimeout: (ms: number, value: unknown, options: object) => mockWait(ms, value, options),
}));

import { BlobError, BlobNotFoundError, BlobPreconditionFailedError } from '@vercel/blob';
import {
  beforeDeadline,
  DamagedJsonError,
  putJson,
  getJson,
  getJsonVersion,
  getTaggedJson,
  holdsJson,
  putJsonIfMatch,
  headBlob,
  deleteBlob,
  deleteBlobIfMatch,
  deleteBlobs,
  listBlobPaths,
  putAllOrNone,
  putContentAddressed,
} from './blobStore';
import { logger } from './logger';

describe('blobStore', () => {
  beforeEach(() => {
    mockPut.mockReset();
    mockHead.mockReset();
    mockDel.mockReset();
    mockList.mockReset();
    mockWait.mockClear();
    vi.stubGlobal('fetch', vi.fn());
  });

  describe('putJson', () => {
    it('serializes the value and uses public/json defaults', async () => {
      mockPut.mockResolvedValue({ url: 'https://blob/x.json', pathname: 'x.json' });

      await putJson('x.json', { hello: 'world' });

      expect(mockPut).toHaveBeenCalledWith('x.json', '{"hello":"world"}', {
        access: 'public',
        contentType: 'application/json',
        addRandomSuffix: false,
        allowOverwrite: false,
      });
    });

    it('honors allowOverwrite + addRandomSuffix when provided', async () => {
      mockPut.mockResolvedValue({ url: 'https://blob/x.json', pathname: 'x.json' });

      await putJson('x.json', { a: 1 }, { allowOverwrite: true, addRandomSuffix: true });

      expect(mockPut).toHaveBeenCalledWith('x.json', '{"a":1}', {
        access: 'public',
        contentType: 'application/json',
        addRandomSuffix: true,
        allowOverwrite: true,
      });
    });

    it('returns the PutBlobResult from @vercel/blob', async () => {
      const blobResult = {
        url: 'https://blob/x.json',
        pathname: 'x.json',
        contentType: 'application/json',
      };
      mockPut.mockResolvedValue(blobResult);

      await expect(putJson('x.json', {})).resolves.toBe(blobResult);
    });

    it('serializes nested structures correctly', async () => {
      mockPut.mockResolvedValue({ url: 'u', pathname: 'p' });
      await putJson('x.json', { a: [1, 2, { b: true }], c: null });
      expect(mockPut).toHaveBeenCalledWith(
        'x.json',
        '{"a":[1,2,{"b":true}],"c":null}',
        expect.any(Object)
      );
    });
  });

  describe('getJson', () => {
    it('returns null when head() throws BlobNotFoundError', async () => {
      mockHead.mockRejectedValue(new BlobNotFoundError());
      expect(await getJson('missing.json')).toBeNull();
    });

    it('propagates non-404 head() errors (e.g. service outage)', async () => {
      mockHead.mockRejectedValue(new Error('Connection timeout'));
      await expect(getJson('x.json')).rejects.toThrow('Connection timeout');
    });

    it('propagates non-BlobNotFoundError typed errors', async () => {
      class BlobAccessError extends Error {
        constructor() {
          super('Access denied');
        }
      }
      mockHead.mockRejectedValue(new BlobAccessError());
      await expect(getJson('x.json')).rejects.toThrow('Access denied');
    });

    it('returns parsed JSON on a successful fetch', async () => {
      mockHead.mockResolvedValue({ url: 'https://blob/x.json' });
      (globalThis.fetch as ReturnType<typeof vi.fn>).mockResolvedValue({
        ok: true,
        status: 200,
        json: async () => ({ hello: 'world' }),
      });

      expect(await getJson<{ hello: string }>('x.json')).toEqual({ hello: 'world' });
    });

    it('returns null when the blob goes between head and fetch', async () => {
      mockHead
        .mockResolvedValueOnce({ url: 'https://blob/x.json' })
        .mockRejectedValueOnce(new BlobNotFoundError());
      (globalThis.fetch as ReturnType<typeof vi.fn>).mockResolvedValue({
        ok: false,
        status: 404,
        statusText: 'Not Found',
      });

      expect(await getJson('x.json')).toBeNull();
    });

    it('throws when the CDN has a 404 for a blob that is there', async () => {
      mockHead.mockResolvedValue({ url: 'https://blob/x.json' });
      (globalThis.fetch as ReturnType<typeof vi.fn>).mockResolvedValue({
        ok: false,
        status: 404,
        statusText: 'Not Found',
      });

      await expect(getJson('x.json')).rejects.toThrow('404');
    });

    it('throws on non-404 fetch failures', async () => {
      mockHead.mockResolvedValue({ url: 'https://blob/x.json' });
      (globalThis.fetch as ReturnType<typeof vi.fn>).mockResolvedValue({
        ok: false,
        status: 500,
        statusText: 'Server Error',
      });

      await expect(getJson('x.json')).rejects.toThrow(/500.*Server Error/);
    });

    it('thrown error message does not include the blob path (no PII leak)', async () => {
      mockHead.mockResolvedValue({ url: 'https://blob/sensitive.json' });
      (globalThis.fetch as ReturnType<typeof vi.fn>).mockResolvedValue({
        ok: false,
        status: 500,
        statusText: 'Server Error',
      });

      try {
        await getJson('users/sensitive-user-id/layouts/secret-layout.json');
        throw new Error('expected to throw');
      } catch (error) {
        const msg = error instanceof Error ? error.message : String(error);
        expect(msg).not.toContain('sensitive-user-id');
        expect(msg).not.toContain('secret-layout');
        expect(msg).toContain('500');
      }
    });

    it('propagates fetch network errors', async () => {
      mockHead.mockResolvedValue({ url: 'https://blob/x.json' });
      (globalThis.fetch as ReturnType<typeof vi.fn>).mockRejectedValue(new Error('network down'));

      await expect(getJson('x.json')).rejects.toThrow('network down');
    });
  });

  describe('getJsonVersion', () => {
    const HEAD = {
      url: 'https://blob/x.json',
      etag: '"abc"',
      uploadedAt: new Date(7000),
      size: 17,
    };
    const VERSION = { value: { hello: 'world' }, etag: '"abc"', uploadedAt: 7000, sizeBytes: 17 };
    const body = (etag: string | null, status = 200) => ({
      ok: status === 200,
      status,
      statusText: 'x',
      headers: new Headers(etag === null ? {} : { etag }),
      json: async () => ({ hello: 'world' }),
    });
    const fetched = (response: unknown): void => {
      (globalThis.fetch as ReturnType<typeof vi.fn>).mockResolvedValue(response);
    };

    it('gives the body with the tag of the blob', async () => {
      mockHead.mockResolvedValue(HEAD);
      fetched(body('"abc"'));
      expect(await getJsonVersion('x.json')).toEqual(VERSION);
    });

    it('takes the weak tag of a compressed body as the tag of its blob', async () => {
      mockHead.mockResolvedValue(HEAD);
      fetched(body('W/"abc"'));
      expect(await getJsonVersion('x.json')).toEqual(VERSION);
    });

    it.each([
      ['the body of an older blob', '"old"'],
      ['a body with no tag', null],
    ])('says stale for %s', async (_name, etag) => {
      mockHead.mockResolvedValue(HEAD);
      fetched(body(etag));
      expect(await getJsonVersion('x.json')).toBe('stale');
    });

    it('returns null for a blob that is not there', async () => {
      mockHead.mockRejectedValueOnce(new BlobNotFoundError());
      expect(await getJsonVersion('x.json')).toBeNull();
      mockHead.mockResolvedValueOnce(HEAD).mockRejectedValueOnce(new BlobNotFoundError());
      fetched(body('"abc"', 404));
      expect(await getJsonVersion('x.json')).toBeNull();
    });

    it('throws on a failed fetch, with no path in the message', async () => {
      mockHead.mockResolvedValue({ url: 'https://blob/users/u1/x.json', etag: '"abc"' });
      fetched(body('"abc"', 500));
      const error = await getJsonVersion('users/u1/x.json').catch((thrown: unknown) => thrown);
      expect(String(error)).toContain('500');
      expect(String(error)).not.toContain('u1');
    });
  });

  describe('getTaggedJson', () => {
    const HEAD = { url: 'https://blob/x.json', etag: '"abc"', uploadedAt: new Date(7000) };
    const body = (etag: string | null, status = 200) =>
      new Response(JSON.stringify({ hello: 'world' }), {
        status,
        headers: etag === null ? {} : { etag },
      });
    const fetched = (response: Response): void => {
      vi.mocked(globalThis.fetch).mockResolvedValue(response);
    };

    it.each([
      ['the tag of the blob', '"abc"', true],
      ['the weak tag of a compressed body', 'W/"abc"', true],
      ['the tag of an older blob', '"old"', false],
      ['no tag', null, false],
    ])('gives the body in each case: %s', async (_name, etag, tagMatches) => {
      mockHead.mockResolvedValue(HEAD);
      fetched(body(etag));
      expect(await getTaggedJson('x.json')).toEqual({
        value: { hello: 'world' },
        tagMatches,
        uploadedAt: 7000,
      });
    });

    it('returns null for a blob that is not there', async () => {
      mockHead.mockRejectedValueOnce(new BlobNotFoundError());
      expect(await getTaggedJson('x.json')).toBeNull();
      mockHead.mockResolvedValueOnce(HEAD).mockRejectedValueOnce(new BlobNotFoundError());
      fetched(body('"abc"', 404));
      expect(await getTaggedJson('x.json')).toBeNull();
    });

    it('throws on a failed fetch, with no path in the message', async () => {
      mockHead.mockResolvedValue({ ...HEAD, url: 'https://blob/users/u1/x.json' });
      fetched(body('"abc"', 500));
      const error = await getTaggedJson('users/u1/x.json').catch((thrown: unknown) => thrown);
      expect(String(error)).toContain('500');
      expect(String(error)).not.toContain('u1');
    });

    it.each([
      ['cut off JSON', '{"hello":"wor', '"abc"', true],
      ['no content', '', '"old"', false],
    ])('tells the state of a blob with %s', async (_name, text, etag, tagMatches) => {
      mockHead.mockResolvedValue(HEAD);
      fetched(new Response(text, { headers: { etag } }));
      const error = await getTaggedJson('x.json').catch((thrown: unknown) => thrown);
      expect(error).toBeInstanceOf(DamagedJsonError);
      expect(error).toMatchObject({ tagMatches, uploadedAt: 7000 });
      expect(String(error)).not.toContain('wor');
    });

    it('does not call a blob damaged when the connection breaks in its body', async () => {
      const broken = new TypeError('terminated');
      mockHead.mockResolvedValue(HEAD);
      fetched(
        new Response(new ReadableStream({ start: (controller) => controller.error(broken) }))
      );
      await expect(getTaggedJson('x.json')).rejects.toBe(broken);
    });
  });

  describe('holdsJson', () => {
    const tagOf = (body: string): string => `"${createHash('md5').update(body).digest('hex')}"`;

    it('knows the bytes that putJson writes by their tag, and reads no body', async () => {
      const value = { name: 'Garage – é', size: 1.5 };
      mockPut.mockResolvedValue({});
      await putJson('x.json', value);
      mockHead.mockResolvedValue({ etag: tagOf(mockPut.mock.calls[0][1] as string) });

      expect(await holdsJson('x.json', value)).toBe(true);
      expect(fetch).not.toHaveBeenCalled();
    });

    it.each([
      ['another body', tagOf('{"name":"Shelf"}')],
      ['a tag that is no digest', '"1"'],
    ])('says false for %s', async (_name, etag) => {
      mockHead.mockResolvedValue({ etag });
      expect(await holdsJson('x.json', { name: 'Garage' })).toBe(false);
    });

    it('says false for a blob that is not there', async () => {
      mockHead.mockRejectedValue(new BlobNotFoundError());
      expect(await holdsJson('missing.json', { name: 'Garage' })).toBe(false);
    });
  });

  describe('putJsonIfMatch', () => {
    it('overwrites only the blob that the tag names', async () => {
      mockPut.mockResolvedValue({});
      expect(await putJsonIfMatch('x.json', { a: 1 }, '"abc"')).toBe(true);
      expect(mockPut).toHaveBeenCalledWith('x.json', '{"a":1}', {
        access: 'public',
        contentType: 'application/json',
        addRandomSuffix: false,
        allowOverwrite: true,
        ifMatch: '"abc"',
      });
    });

    it('says false when another write replaced the blob', async () => {
      mockPut.mockRejectedValue(new BlobPreconditionFailedError());
      expect(await putJsonIfMatch('x.json', { a: 1 }, '"abc"')).toBe(false);
    });

    it('propagates each other failure', async () => {
      mockPut.mockRejectedValue(new Error('outage'));
      await expect(putJsonIfMatch('x.json', { a: 1 }, '"abc"')).rejects.toThrow('outage');
    });
  });

  describe('headBlob', () => {
    it('returns the head result on success', async () => {
      const meta = { url: 'https://blob/x.json', size: 123, uploadedAt: new Date() };
      mockHead.mockResolvedValue(meta);
      expect(await headBlob('x.json')).toBe(meta);
    });

    it('returns null when head() throws BlobNotFoundError', async () => {
      mockHead.mockRejectedValue(new BlobNotFoundError());
      expect(await headBlob('x.json')).toBeNull();
    });

    it('propagates non-404 head() errors', async () => {
      mockHead.mockRejectedValue(new Error('Service unavailable'));
      await expect(headBlob('x.json')).rejects.toThrow('Service unavailable');
    });
  });

  describe('putContentAddressed', () => {
    const bytes = new Uint8Array([1, 2, 3]);

    it('writes once, public and never overwriting, when the path is free', async () => {
      mockHead.mockRejectedValue(new BlobNotFoundError());
      mockPut.mockResolvedValue({ url: 'https://blob/meshes/h', pathname: 'meshes/h' });

      expect(await putContentAddressed('meshes/h', bytes, 'application/octet-stream')).toBe(
        'https://blob/meshes/h'
      );
      expect(mockPut).toHaveBeenCalledTimes(1);
      const [path, body, options] = mockPut.mock.calls[0] as [string, Buffer, unknown];
      expect(path).toBe('meshes/h');
      expect([...body]).toEqual([1, 2, 3]);
      expect(options).toEqual({
        access: 'public',
        contentType: 'application/octet-stream',
        addRandomSuffix: false,
        allowOverwrite: false,
      });
    });

    it('skips the write when the content is already stored', async () => {
      mockHead.mockResolvedValue({ url: 'https://blob/meshes/h' });

      expect(await putContentAddressed('meshes/h', bytes, 'application/octet-stream')).toBe(
        'https://blob/meshes/h'
      );
      expect(mockPut).not.toHaveBeenCalled();
    });

    it('resolves to the winner when a racing writer stored it first', async () => {
      mockHead
        .mockRejectedValueOnce(new BlobNotFoundError())
        .mockResolvedValueOnce({ url: 'https://blob/meshes/h' });
      mockPut.mockRejectedValue(new Error('This blob already exists'));

      expect(await putContentAddressed('meshes/h', bytes, 'application/octet-stream')).toBe(
        'https://blob/meshes/h'
      );
    });

    it('propagates a put failure that left nothing behind', async () => {
      mockHead.mockRejectedValue(new BlobNotFoundError());
      mockPut.mockRejectedValue(new Error('blob storage down'));

      await expect(
        putContentAddressed('meshes/h', bytes, 'application/octet-stream')
      ).rejects.toThrow('blob storage down');
    });
  });

  describe('putAllOrNone', () => {
    const upload = (path: string) => ({ path, body: Buffer.from(path), contentType: 'image/webp' });
    const FILES = [upload('a.webp'), upload('b.webp'), upload('c.webp')];
    const later = <T>(value: T): Promise<T> =>
      new Promise((resolve) => setTimeout(() => resolve(value), 5));

    it('gives the URLs in the order of the list, whatever lands first', async () => {
      mockPut.mockImplementation((path: string) =>
        path === 'a.webp' ? later({ url: 'u/a' }) : Promise.resolve({ url: `u/${path[0]}` })
      );

      expect(await putAllOrNone(FILES)).toEqual(['u/a', 'u/b', 'u/c']);
      expect(mockPut).toHaveBeenCalledWith('a.webp', FILES[0].body, {
        access: 'public',
        contentType: 'image/webp',
        addRandomSuffix: false,
        allowOverwrite: false,
      });
      expect(mockDel).not.toHaveBeenCalled();
    });

    it('asks for a random suffix only for a file that wants one', async () => {
      mockPut.mockResolvedValue({ url: 'u' });
      await putAllOrNone([{ ...upload('a.webp'), addRandomSuffix: true }, upload('b.webp')]);
      expect(mockPut.mock.calls.map((call) => call[2] as object)).toEqual([
        expect.objectContaining({ addRandomSuffix: true, allowOverwrite: false }),
        expect.objectContaining({ addRandomSuffix: false, allowOverwrite: false }),
      ]);
    });

    it('lets a repeated upload replace its own file only where the caller allows it', async () => {
      mockPut.mockResolvedValue({ url: 'u' });
      await putAllOrNone([{ ...upload('a.webp'), allowOverwrite: true }, upload('b.webp')]);
      expect(mockPut.mock.calls.map((call) => call[2] as object)).toEqual([
        expect.objectContaining({ allowOverwrite: true }),
        expect.objectContaining({ allowOverwrite: false }),
      ]);
    });

    it('deletes the files that landed, also after the failure, and throws that failure', async () => {
      const failure = new Error('outage');
      mockPut
        .mockResolvedValueOnce({ url: 'u/a' })
        .mockRejectedValueOnce(failure)
        .mockReturnValueOnce(later({ url: 'u/c' }));
      mockDel.mockResolvedValue(undefined);

      await expect(putAllOrNone(FILES)).rejects.toBe(failure);
      expect(mockDel).toHaveBeenCalledTimes(1);
      expect(mockDel).toHaveBeenCalledWith(['u/a', 'u/c']);
    });

    it('deletes a file whose answer got lost too, where the path is the caller’s own', async () => {
      const failure = new Error('outage');
      mockPut.mockResolvedValueOnce({ url: 'u/a' }).mockRejectedValue(failure);
      mockDel.mockResolvedValue(undefined);
      const own = { allowOverwrite: true };
      await expect(
        putAllOrNone([
          { ...upload('a.webp'), ...own },
          { ...upload('b.webp'), ...own },
          { ...upload('c.webp'), ...own, addRandomSuffix: true },
          upload('d.webp'),
        ])
      ).rejects.toBe(failure);
      expect(mockDel.mock.calls).toEqual([[['u/a', 'b.webp']]]);
    });

    it('deletes nothing when nothing landed', async () => {
      mockPut.mockRejectedValue(new Error('outage'));
      await expect(putAllOrNone(FILES)).rejects.toThrow('outage');
      expect(mockDel).not.toHaveBeenCalled();
    });

    it('throws the upload failure, not the failure of the cleanup, and logs the leftovers', async () => {
      const logged = vi.spyOn(logger, 'error').mockImplementation(() => undefined);
      mockPut.mockResolvedValueOnce({ url: 'u/a' }).mockRejectedValue(new Error('outage'));
      mockDel.mockRejectedValue(new Error('delete refused'));

      await expect(putAllOrNone(FILES)).rejects.toThrow('outage');
      expect(logged).toHaveBeenCalledWith(expect.any(String), {
        files: 1,
        error: 'delete refused',
      });
      logged.mockRestore();
    });

    it('writes nothing for an empty list', async () => {
      expect(await putAllOrNone([])).toEqual([]);
      expect(mockPut).not.toHaveBeenCalled();
    });
  });

  describe('deleteBlobIfMatch', () => {
    it('deletes only the blob that the tag names', async () => {
      mockDel.mockResolvedValue(undefined);
      expect(await deleteBlobIfMatch('x.json', '"abc"')).toBe(true);
      expect(mockDel).toHaveBeenCalledWith('x.json', { ifMatch: '"abc"' });
    });

    it('says false when another write replaced the blob', async () => {
      mockDel.mockRejectedValue(new BlobPreconditionFailedError());
      expect(await deleteBlobIfMatch('x.json', '"abc"')).toBe(false);
    });

    it('propagates each other failure', async () => {
      mockDel.mockRejectedValue(new Error('outage'));
      await expect(deleteBlobIfMatch('x.json', '"abc"')).rejects.toThrow('outage');
    });

    it.each([
      ['a plain BlobError', new BlobError('The specified key does not exist.')],
      ['BlobNotFoundError', new BlobNotFoundError()],
    ])('says true when the blob is already gone, with %s', async (_name, failure) => {
      mockDel.mockRejectedValue(failure);
      mockHead.mockRejectedValue(new BlobNotFoundError());
      expect(await deleteBlobIfMatch('x.json', '"abc"')).toBe(true);
      expect(mockHead).toHaveBeenCalledWith('x.json');
    });

    it('rejects with the failure of the delete while the blob still exists', async () => {
      const failure = new BlobError('outage');
      mockDel.mockRejectedValue(failure);
      mockHead.mockResolvedValue({ url: 'https://blob/x.json', etag: '"abc"' });
      await expect(deleteBlobIfMatch('x.json', '"abc"')).rejects.toBe(failure);
      expect(mockHead).toHaveBeenCalledWith('x.json');
    });

    it('rejects with the failure of the delete when the check for the blob fails too', async () => {
      const failure = new BlobError('outage');
      mockDel.mockRejectedValue(failure);
      mockHead.mockRejectedValue(new Error('head refused'));
      await expect(deleteBlobIfMatch('x.json', '"abc"')).rejects.toBe(failure);
      expect(mockHead).toHaveBeenCalledWith('x.json');
    });
  });

  describe('deleteBlob', () => {
    it('forwards to del()', async () => {
      mockDel.mockResolvedValue(undefined);
      await deleteBlob('x.json');
      expect(mockDel).toHaveBeenCalledWith('x.json');
    });

    it('propagates errors from del()', async () => {
      mockDel.mockRejectedValue(new Error('blob storage down'));
      await expect(deleteBlob('x.json')).rejects.toThrow('blob storage down');
    });
  });

  describe('beforeDeadline', () => {
    it.each([
      ['ends', async () => 'done'],
      ['fails', async () => Promise.reject(new Error('refused'))],
    ])('leaves no listener on the deadline when the work %s', async (_, work) => {
      const { signal } = new AbortController();
      const added = vi.spyOn(signal, 'addEventListener');
      const removed = vi.spyOn(signal, 'removeEventListener');

      await beforeDeadline<string>(signal, work).catch(() => undefined);

      expect(added).toHaveBeenCalledTimes(1);
      expect(removed).toHaveBeenCalledWith('abort', added.mock.calls[0][1]);
    });

    it('throws at the deadline although the work goes on', async () => {
      const deadline = new AbortController();
      const answer = beforeDeadline(deadline.signal, () => new Promise<never>(() => undefined));
      deadline.abort(new Error('too late'));
      await expect(answer).rejects.toThrow('too late');
    });
  });

  describe('deleteBlobs', () => {
    const NEVER = new AbortController().signal;
    const paths = (count: number): string[] => Array.from({ length: count }, (_, i) => `p${i}`);
    const batches = (): string[][] => mockDel.mock.calls.map((call) => call[0] as string[]);

    beforeEach(() => {
      vi.spyOn(logger, 'warn').mockImplementation(() => undefined);
    });

    it('deletes in batches of 100, at most four at a time', async () => {
      let running = 0;
      let mostRunning = 0;
      mockDel.mockImplementation(async () => {
        running += 1;
        mostRunning = Math.max(mostRunning, running);
        await new Promise((resolve) => setTimeout(resolve, 1));
        running -= 1;
      });

      expect(await deleteBlobs(paths(950), NEVER)).toEqual([]);
      expect(batches().map((batch) => batch.length)).toEqual([...Array<number>(9).fill(100), 50]);
      expect(batches().flat()).toEqual(paths(950));
      expect(mostRunning).toBe(4);
      expect(mockWait).not.toHaveBeenCalled();
    });

    it('tries a failed batch once more after a pause, and gives nothing back when that works', async () => {
      mockDel.mockRejectedValueOnce(new Error('busy')).mockResolvedValue(undefined);
      mockWait.mockImplementationOnce(async () => {
        expect(mockDel).toHaveBeenCalledTimes(1);
        return undefined;
      });
      expect(await deleteBlobs(['a', 'b'], NEVER)).toEqual([]);
      expect(mockWait).toHaveBeenCalledExactlyOnceWith(1000, undefined, { signal: NEVER });
      expect(batches()).toEqual([
        ['a', 'b'],
        ['a', 'b'],
      ]);
    });

    it('gives back the files of a batch that fails twice, and deletes the others', async () => {
      mockDel.mockImplementation(async (batch: string[]) => {
        if (batch.includes('p150')) throw new Error('refused');
      });
      expect(await deleteBlobs(paths(250), NEVER)).toEqual(paths(250).slice(100, 200));
      expect(mockDel).toHaveBeenCalledTimes(4);
    });

    it('sends nothing for an empty list', async () => {
      expect(await deleteBlobs([], NEVER)).toEqual([]);
      expect(mockDel).not.toHaveBeenCalled();
    });

    it('gives back what is open at the deadline, and starts nothing after it', async () => {
      const deadline = new AbortController();
      mockDel.mockResolvedValueOnce(undefined).mockReturnValue(new Promise(() => undefined));
      const left = deleteBlobs(paths(900), deadline.signal);
      await vi.waitFor(() => expect(mockDel).toHaveBeenCalledTimes(5));
      deadline.abort();

      expect((await left).sort()).toEqual(paths(900).slice(100).sort());
      expect(mockDel).toHaveBeenCalledTimes(5);
    });
  });

  describe('listBlobPaths', () => {
    const NEVER = new AbortController().signal;
    const page = (pathname: string, cursor?: string) => ({
      blobs: [{ pathname }],
      hasMore: cursor !== undefined,
      cursor,
    });

    it('reads every page', async () => {
      mockList.mockResolvedValueOnce(page('u/a', 'next')).mockResolvedValueOnce(page('u/b'));
      expect(await listBlobPaths('u/', NEVER)).toEqual(['u/a', 'u/b']);
      expect(mockList.mock.calls.map((call) => call[0] as object)).toEqual([
        expect.objectContaining({ prefix: 'u/', cursor: undefined }),
        expect.objectContaining({ prefix: 'u/', cursor: 'next' }),
      ]);
    });

    it('throws when a page fails, and at the deadline', async () => {
      mockList
        .mockResolvedValueOnce(page('u/a', 'next'))
        .mockRejectedValueOnce(new Error('outage'));
      await expect(listBlobPaths('u/', NEVER)).rejects.toThrow('outage');

      const deadline = new AbortController();
      mockList.mockReturnValue(new Promise(() => undefined));
      const listing = listBlobPaths('u/', deadline.signal);
      deadline.abort(new Error('too late'));
      await expect(listing).rejects.toThrow('too late');
    });
  });
});
