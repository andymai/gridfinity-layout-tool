import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import {
  apiNetworkError,
  apiRateLimited,
  apiServerError,
  apiTimeout,
  apiUnauthorized,
  err,
  ok,
  type ApiError,
} from '@/core/result';
import {
  __resetShareUploadsForTests,
  dropWaitingUpload,
  keepShareLayout,
  queueShareUpload,
  UPLOAD_RETRY_DELAYS_MS,
  type ShareUpload,
  type UploadAnswer,
} from './shareUploads';

const SHARE = 'share-1';

/**
 * Uploads whose result the test gives. `runs` lists the keys in send order,
 * and `records` the name of each request that recorded a save.
 */
function uploads() {
  const runs: string[] = [];
  const records: string[] = [];
  const refusals: string[] = [];
  const finishers: ((answer: UploadAnswer) => void)[] = [];
  /** The layout that the uploader holds now. Only an upload of it is current. */
  let latest: string | null = null;
  const make = (key: string, name = key): ShareUpload => {
    latest = key;
    return {
      key,
      send: () =>
        new Promise<UploadAnswer>((resolve) => {
          runs.push(key);
          finishers.push(resolve);
        }),
      record: () => {
        records.push(name);
      },
      content: () => key,
      refusalStands: () => latest === key,
      refused: () => {
        refusals.push(key);
      },
      current: () => latest === key,
    };
  };
  const replaceLayout = (key: string): void => {
    latest = key;
  };
  const answerNext = async (answer: UploadAnswer): Promise<void> => {
    finishers.shift()?.(answer);
    for (let i = 0; i < 5; i++) await Promise.resolve();
  };
  /** A save, or an answer that a retry cannot change. */
  const finishNext = (saved: boolean): Promise<void> =>
    answerNext(saved ? ok({ lastUpdatedAt: '2026-11-01T10:00:00.000Z' }) : err(apiUnauthorized()));
  const failNext = (error: ApiError = apiServerError(503)): Promise<void> => answerNext(err(error));
  return { runs, records, refusals, make, replaceLayout, finishNext, failNext };
}

describe('shareUploads', () => {
  beforeEach(() => {
    __resetShareUploadsForTests();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('runs one upload at a time, then the latest request that waited', async () => {
    const { runs, make, finishNext } = uploads();
    queueShareUpload(SHARE, make('a'));
    queueShareUpload(SHARE, make('b'));
    queueShareUpload(SHARE, make('c'));
    expect(runs).toEqual(['a']);

    await finishNext(true);
    expect(runs).toEqual(['a', 'c']);
  });

  it('runs uploads to other shares at once', () => {
    const { runs, make } = uploads();
    queueShareUpload(SHARE, make('a'));
    queueShareUpload('share-2', make('b'));
    expect(runs).toEqual(['a', 'b']);
  });

  it('records, and does not send, a waiting request for the layout that the link just took', async () => {
    const { runs, records, make, finishNext } = uploads();
    queueShareUpload(SHARE, make('a', 'first'));
    queueShareUpload(SHARE, make('a', 'second'));
    await finishNext(true);
    expect(runs).toEqual(['a']);
    expect(records).toEqual(['first', 'second']);
  });

  it('records nothing for an upload that the link did not take', async () => {
    const { records, make, finishNext } = uploads();
    queueShareUpload(SHARE, make('a'));
    await finishNext(false);
    expect(records).toEqual([]);
  });

  it('runs a waiting request for the same layout when the upload fails', async () => {
    const { runs, make, finishNext } = uploads();
    queueShareUpload(SHARE, make('a'));
    queueShareUpload(SHARE, make('a'));
    await finishNext(false);
    expect(runs).toEqual(['a', 'a']);
  });

  it('keeps a saved layout only behind an upload that can replace it', async () => {
    const { runs, make, finishNext } = uploads();
    keepShareLayout(SHARE, make('saved'));
    expect(runs).toEqual([]);

    queueShareUpload(SHARE, make('a'));
    queueShareUpload(SHARE, make('b'));
    keepShareLayout(SHARE, make('saved'));
    await finishNext(true);
    expect(runs).toEqual(['a', 'saved']);
  });

  it('drops what waits', async () => {
    const { runs, make, finishNext } = uploads();
    queueShareUpload(SHARE, make('a'));
    queueShareUpload(SHARE, make('b'));
    dropWaitingUpload(SHARE);
    await finishNext(true);
    expect(runs).toEqual(['a']);
  });

  describe('an upload that failed with a retryable error', () => {
    beforeEach(() => {
      vi.useFakeTimers();
    });

    it('runs again after a wait, and records the save', async () => {
      const { runs, records, make, failNext, finishNext } = uploads();
      queueShareUpload(SHARE, make('a'));
      await failNext(apiServerError(503));
      await vi.advanceTimersByTimeAsync(UPLOAD_RETRY_DELAYS_MS[0] - 1);
      expect(runs).toEqual(['a']);

      await vi.advanceTimersByTimeAsync(1);
      expect(runs).toEqual(['a', 'a']);
      await finishNext(true);
      expect(records).toEqual(['a']);
    });

    it.each<ApiError>([apiNetworkError(), apiRateLimited(30), apiTimeout()])(
      'runs again after $code',
      async (error) => {
        const { runs, make, failNext } = uploads();
        queueShareUpload(SHARE, make('a'));
        await failNext(error);
        await vi.advanceTimersByTimeAsync(UPLOAD_RETRY_DELAYS_MS[0]);
        expect(runs).toEqual(['a', 'a']);
      }
    );

    it('stops after the last wait', async () => {
      const { runs, make, failNext } = uploads();
      queueShareUpload(SHARE, make('a'));
      for (const delay of UPLOAD_RETRY_DELAYS_MS) {
        await failNext();
        await vi.advanceTimersByTimeAsync(delay);
      }
      await failNext();
      await vi.runAllTimersAsync();
      expect(runs).toHaveLength(UPLOAD_RETRY_DELAYS_MS.length + 1);
    });

    it('gives way to a newer upload', async () => {
      const { runs, make, failNext } = uploads();
      queueShareUpload(SHARE, make('a'));
      await failNext();
      queueShareUpload(SHARE, make('b'));
      await vi.runAllTimersAsync();
      expect(runs).toEqual(['a', 'b']);
    });

    it('stops when the link holds the layout, or a newer one replaces it', async () => {
      const { runs, make, failNext } = uploads();
      queueShareUpload(SHARE, make('a'));
      await failNext();
      keepShareLayout(SHARE, make('saved'));
      await vi.runAllTimersAsync();
      expect(runs).toEqual(['a']);

      queueShareUpload(SHARE, make('b'));
      await failNext();
      dropWaitingUpload(SHARE);
      await vi.runAllTimersAsync();
      expect(runs).toEqual(['a', 'b']);
    });

    it('does not run when a newer edit came while it was in flight', async () => {
      const { runs, make, replaceLayout, failNext } = uploads();
      queueShareUpload(SHARE, make('a'));
      replaceLayout('b');
      dropWaitingUpload(SHARE);
      await failNext();
      await vi.runAllTimersAsync();
      expect(runs).toEqual(['a']);
    });

    it('waits for a current() that answers later, and loses to a newer upload in that time', async () => {
      const { runs, make, failNext } = uploads();
      let answer: (current: boolean) => void = () => undefined;
      const slow: ShareUpload = {
        ...make('a'),
        current: () =>
          new Promise<boolean>((resolve) => {
            answer = resolve;
          }),
      };
      queueShareUpload(SHARE, slow);
      await failNext();
      await vi.advanceTimersByTimeAsync(UPLOAD_RETRY_DELAYS_MS[0]);
      queueShareUpload(SHARE, make('b'));
      answer(true);
      await vi.runAllTimersAsync();
      expect(runs).toEqual(['a', 'b']);
    });

    it('runs when a current() that answers later says yes', async () => {
      const { runs, make, failNext } = uploads();
      queueShareUpload(SHARE, { ...make('a'), current: () => Promise.resolve(true) });
      await failNext();
      await vi.advanceTimersByTimeAsync(UPLOAD_RETRY_DELAYS_MS[0]);
      expect(runs).toEqual(['a', 'a']);
    });

    it('does not run when a newer layout came during the wait, with no upload of its own', async () => {
      const { runs, make, replaceLayout, failNext } = uploads();
      queueShareUpload(SHARE, make('a'));
      await failNext();
      replaceLayout('remote');
      await vi.runAllTimersAsync();
      expect(runs).toEqual(['a']);
    });
  });

  describe('a refusal', () => {
    async function refuse(from: ReturnType<typeof uploads>, key: string): Promise<void> {
      queueShareUpload(SHARE, from.make(key));
      await from.finishNext(false);
    }

    it('is told once for each layout, also when another one came in between', async () => {
      const from = uploads();
      await refuse(from, 'a');
      await refuse(from, 'a');
      expect(from.refusals).toEqual(['a']);

      await refuse(from, 'b');
      queueShareUpload(SHARE, from.make('c'));
      await from.finishNext(true);
      await refuse(from, 'b');
      keepShareLayout(SHARE, from.make('c'));
      await refuse(from, 'b');
      expect(from.refusals).toEqual(['a', 'b', 'b', 'b']);
    });

    it('is not told when another layout replaced the refused one', async () => {
      const from = uploads();
      queueShareUpload(SHARE, from.make('a'));
      from.replaceLayout('remote');
      await from.finishNext(false);

      queueShareUpload(SHARE, from.make('b'));
      queueShareUpload(SHARE, from.make('c'));
      await from.finishNext(false);
      await from.finishNext(true);
      expect(from.refusals).toEqual([]);
    });

    it('is not told when a newer upload starts while refusalStands() reads storage', async () => {
      const from = uploads();
      let answer: (stands: boolean) => void = () => undefined;
      queueShareUpload(SHARE, {
        ...from.make('a'),
        refusalStands: () =>
          new Promise<boolean>((resolve) => {
            answer = resolve;
          }),
      });
      await from.finishNext(false);
      queueShareUpload(SHARE, from.make('b'));
      answer(true);
      await from.finishNext(true);
      expect(from.refusals).toEqual([]);
    });

    it('is not told for an error that a retry can correct', async () => {
      const from = uploads();
      queueShareUpload(SHARE, from.make('a'));
      await from.failNext();
      expect(from.refusals).toEqual([]);
    });
  });

  it('does not run again when the link refused the upload, or the send threw', async () => {
    vi.useFakeTimers();
    const { runs, make, finishNext } = uploads();
    queueShareUpload(SHARE, make('a'));
    await finishNext(false);
    queueShareUpload(SHARE, {
      key: 'b',
      send: () => {
        runs.push('b');
        return Promise.reject(new Error('bug'));
      },
      record: () => undefined,
      content: () => 'b',
      refusalStands: () => true,
      refused: () => undefined,
      current: () => true,
    });
    for (let i = 0; i < 5; i++) await Promise.resolve();
    await vi.runAllTimersAsync();
    expect(runs).toEqual(['a', 'b']);
  });
});
