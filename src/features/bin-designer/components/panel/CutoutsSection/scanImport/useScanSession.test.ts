import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { renderHook, act } from '@testing-library/react';
import { useScanSession } from './useScanSession';

function jsonResponse(status: number, body: unknown): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: () => Promise.resolve(body),
  } as Response;
}

const flush = async (): Promise<void> => {
  await act(async () => {
    await Promise.resolve();
    await Promise.resolve();
  });
};

describe('useScanSession', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('creates a session and exposes its URL while waiting', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse(201, { token: 't', url: '/scan/t' }));
    vi.stubGlobal('fetch', fetchMock);

    const { result } = renderHook(() => useScanSession(true, vi.fn()));
    await flush();

    expect(result.current.phase).toBe('waiting');
    expect(result.current.url).toBe('/scan/t');
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/scan-session',
      expect.objectContaining({ method: 'POST' })
    );
  });

  it('opens a fresh session when the attempt is bumped after one became unavailable', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse(503, {}))
      .mockResolvedValueOnce(jsonResponse(201, { token: 'u', url: '/scan/u' }));
    vi.stubGlobal('fetch', fetchMock);

    const { result, rerender } = renderHook(
      ({ attempt }) => useScanSession(true, vi.fn(), attempt),
      {
        initialProps: { attempt: 0 },
      }
    );
    await flush();
    expect(result.current.phase).toBe('unavailable');

    rerender({ attempt: 1 });
    await flush();
    expect(result.current.phase).toBe('waiting');
    expect(result.current.url).toBe('/scan/u');
  });

  it('hands the uploaded SVG to onSvg once polling sees it ready', async () => {
    const onSvg = vi.fn();
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse(201, { token: 't', url: '/scan/t' }))
      .mockResolvedValueOnce(jsonResponse(200, { status: 'pending' }))
      .mockResolvedValueOnce(jsonResponse(200, { status: 'ready', svg: '<svg/>' }));
    vi.stubGlobal('fetch', fetchMock);

    renderHook(() => useScanSession(true, onSvg));
    await flush();

    await act(async () => {
      await vi.advanceTimersByTimeAsync(1500);
    });
    expect(onSvg).not.toHaveBeenCalled();

    await act(async () => {
      await vi.advanceTimersByTimeAsync(1500);
    });
    expect(onSvg).toHaveBeenCalledWith('<svg/>');
  });

  it('delivers each new outline by createdAt and keeps polling', async () => {
    const onSvg = vi.fn();
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse(201, { token: 't', url: '/scan/t' }))
      .mockResolvedValueOnce(
        jsonResponse(200, { status: 'ready', svg: '<svg id="a"/>', createdAt: 'A' })
      )
      .mockResolvedValueOnce(
        jsonResponse(200, { status: 'ready', svg: '<svg id="a"/>', createdAt: 'A' })
      )
      .mockResolvedValueOnce(
        jsonResponse(200, { status: 'ready', svg: '<svg id="b"/>', createdAt: 'B' })
      );
    vi.stubGlobal('fetch', fetchMock);

    renderHook(() => useScanSession(true, onSvg));
    await flush();

    await act(async () => {
      await vi.advanceTimersByTimeAsync(1500);
    });
    expect(onSvg).toHaveBeenCalledTimes(1);
    expect(onSvg).toHaveBeenLastCalledWith('<svg id="a"/>');

    await act(async () => {
      await vi.advanceTimersByTimeAsync(1500);
    });
    expect(onSvg).toHaveBeenCalledTimes(1);

    await act(async () => {
      await vi.advanceTimersByTimeAsync(1500);
    });
    expect(onSvg).toHaveBeenCalledTimes(2);
    expect(onSvg).toHaveBeenLastCalledWith('<svg id="b"/>');
  });

  it('gives the step of the phone from each poll, and none before the phone opens the link', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse(201, { token: 't', url: '/scan/t' }))
      .mockResolvedValueOnce(jsonResponse(200, { status: 'pending', step: null }))
      .mockResolvedValueOnce(jsonResponse(200, { status: 'pending', step: 'photo' }))
      .mockResolvedValueOnce(
        jsonResponse(200, { status: 'ready', svg: '<svg/>', createdAt: 'A', step: 'sent' })
      )
      .mockResolvedValueOnce(
        jsonResponse(200, { status: 'ready', svg: '<svg/>', createdAt: 'A', step: 'opened' })
      );
    vi.stubGlobal('fetch', fetchMock);

    const { result } = renderHook(() => useScanSession(true, vi.fn()));
    await flush();
    expect(result.current.step).toBeNull();

    const seen: (string | null)[] = [];
    for (let poll = 0; poll < 4; poll += 1) {
      await act(async () => {
        await vi.advanceTimersByTimeAsync(1500);
      });
      seen.push(result.current.step);
    }
    expect(seen).toEqual([null, 'photo', 'sent', 'opened']);
  });

  it('reads a step it does not know, or none from an older API, as no step', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse(201, { token: 't', url: '/scan/t' }))
      .mockResolvedValueOnce(jsonResponse(200, { status: 'pending', step: 'review' }))
      .mockResolvedValueOnce(jsonResponse(200, { status: 'pending', step: 'teleported' }))
      .mockResolvedValueOnce(jsonResponse(200, { status: 'pending' }));
    vi.stubGlobal('fetch', fetchMock);

    const { result } = renderHook(() => useScanSession(true, vi.fn()));
    await flush();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1500);
    });
    expect(result.current.step).toBe('review');
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1500);
    });
    expect(result.current.step).toBeNull();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1500);
    });
    expect(result.current.step).toBeNull();
  });

  it('keeps the newer step when an older poll answers late', async () => {
    let answerFirst: (response: Response) => void = () => undefined;
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse(201, { token: 't', url: '/scan/t' }))
      .mockReturnValueOnce(
        new Promise<Response>((resolve) => {
          answerFirst = resolve;
        })
      )
      .mockResolvedValueOnce(jsonResponse(200, { status: 'pending', step: 'review' }));
    vi.stubGlobal('fetch', fetchMock);

    const { result } = renderHook(() => useScanSession(true, vi.fn()));
    await flush();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(3000);
    });
    expect(result.current.step).toBe('review');

    answerFirst(jsonResponse(200, { status: 'pending', step: 'photo' }));
    await flush();
    expect(result.current.step).toBe('review');
  });

  it('drops the step when the session starts again', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse(201, { token: 't', url: '/scan/t' }))
      .mockResolvedValueOnce(jsonResponse(200, { status: 'pending', step: 'photo' }))
      .mockResolvedValueOnce(jsonResponse(201, { token: 'u', url: '/scan/u' }));
    vi.stubGlobal('fetch', fetchMock);

    const { result, rerender } = renderHook(
      ({ attempt }) => useScanSession(true, vi.fn(), attempt),
      { initialProps: { attempt: 0 } }
    );
    await flush();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1500);
    });
    expect(result.current.step).toBe('photo');

    rerender({ attempt: 1 });
    await flush();
    expect(result.current.step).toBeNull();
  });

  it('marks the session expired even after delivering when polling 404s', async () => {
    const onSvg = vi.fn();
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse(201, { token: 't', url: '/scan/t' }))
      .mockResolvedValueOnce(jsonResponse(200, { status: 'ready', svg: '<svg/>', createdAt: 'A' }))
      .mockResolvedValueOnce(jsonResponse(404, { error: 'expired' }));
    vi.stubGlobal('fetch', fetchMock);

    const { result } = renderHook(() => useScanSession(true, onSvg));
    await flush();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1500);
    });
    expect(onSvg).toHaveBeenCalledOnce();

    await act(async () => {
      await vi.advanceTimersByTimeAsync(1500);
    });
    expect(result.current.phase).toBe('expired');
  });

  it('falls back to unavailable when the session cannot be created', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValueOnce(jsonResponse(503, { error: 'nope' })));

    const { result } = renderHook(() => useScanSession(true, vi.fn()));
    await flush();

    expect(result.current.phase).toBe('unavailable');
  });

  it('marks the session expired when polling 404s', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse(201, { token: 't', url: '/scan/t' }))
      .mockResolvedValueOnce(jsonResponse(404, { error: 'expired' }));
    vi.stubGlobal('fetch', fetchMock);

    const { result } = renderHook(() => useScanSession(true, vi.fn()));
    await flush();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1500);
    });

    expect(result.current.phase).toBe('expired');
  });

  it('does nothing while inactive', () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    renderHook(() => useScanSession(false, vi.fn()));
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
