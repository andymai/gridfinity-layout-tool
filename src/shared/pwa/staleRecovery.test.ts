// @vitest-environment jsdom
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import {
  __resetForTests,
  isChunkLoadError,
  recoverStaleBundle,
  reloadApp,
  RELOAD_GRACE_MS,
  STALE_RECOVERY_FLAG,
} from './staleRecovery';
import { _resetSaversForTests, reloadAfter, saveBeforeReload } from './saveBeforeReload';
import { watchLeaving } from '@/shared/pwa/pageLeave';
import { useToastStore } from '@/core/store/toast';
import { resetAllStores } from '@/test/testUtils';

const capture = vi.fn();
vi.mock('@/shared/analytics/posthog/init', () => ({
  getPosthogInstance: () => ({ capture }),
}));

const reload = vi.fn();
const cacheDelete = vi.fn().mockResolvedValue(true);
const unregister = vi.fn().mockResolvedValue(true);
const fetchMock = vi.fn<typeof fetch>();

const realLocation = window.location;

beforeEach(() => {
  resetAllStores();
  fetchMock.mockReset().mockImplementation(async () => new Response('{}'));
  vi.stubGlobal('fetch', fetchMock);
  sessionStorage.clear();
  __resetForTests();
  _resetSaversForTests();
  capture.mockClear();
  reload.mockClear();
  cacheDelete.mockClear();
  unregister.mockClear();

  // Location's fields are prototype accessors, so a spread copies none of them —
  // stub exactly the fields test subjects read (reload, plus href/origin for
  // incidental readers).
  Object.defineProperty(window, 'location', {
    configurable: true,
    value: { href: realLocation.href, origin: realLocation.origin, reload },
  });

  vi.stubGlobal('caches', {
    keys: vi
      .fn()
      .mockResolvedValue(['gridfinity-v1-precache-abc', 'wasm-binaries', 'shared-layouts']),
    delete: cacheDelete,
  });

  vi.stubGlobal('navigator', {
    onLine: true,
    serviceWorker: {
      getRegistrations: vi.fn().mockResolvedValue([{ unregister }, { unregister }]),
    },
  });
});

afterEach(() => {
  Object.defineProperty(window, 'location', { configurable: true, value: realLocation });
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

/** The reload landed: module state is gone, sessionStorage survives. */
function simulateReload(): void {
  __resetForTests();
  reload.mockClear();
}

describe('recoverStaleBundle', () => {
  it('clears the precache, unregisters SWs, and reloads', async () => {
    const started = await recoverStaleBundle('wasm_load_failure');

    expect(started).toBe(true);
    // Drops the precache, leaves unrelated caches (shared-layouts) alone.
    expect(cacheDelete).toHaveBeenCalledWith('gridfinity-v1-precache-abc');
    expect(cacheDelete).not.toHaveBeenCalledWith('shared-layouts');
    expect(unregister).toHaveBeenCalledTimes(2);
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it('drops the wasm cache only for a caller that implicates it', async () => {
    await recoverStaleBundle('wasm_load_failure', { dropWasmCache: true });
    expect(cacheDelete).toHaveBeenCalledWith('wasm-binaries');
  });

  it('spares the wasm cache for a chunk failure, which does not implicate it', async () => {
    // Several megabytes whose hash usually survives a deploy, so re-downloading
    // it buys a route-chunk recovery nothing.
    await recoverStaleBundle('chunk_load_failure');
    expect(cacheDelete).not.toHaveBeenCalledWith('wasm-binaries');
  });

  it('declines while offline, since unregistering the SW would strip the shell', async () => {
    vi.stubGlobal('navigator', {
      onLine: false,
      serviceWorker: { getRegistrations: vi.fn().mockResolvedValue([{ unregister }]) },
    });

    expect(await recoverStaleBundle('chunk_load_failure')).toBe(false);
    expect(unregister).not.toHaveBeenCalled();
    expect(cacheDelete).not.toHaveBeenCalled();
    expect(reload).not.toHaveBeenCalled();
  });

  it('does not burn the session guard on a declined offline attempt', async () => {
    vi.stubGlobal('navigator', { onLine: false, serviceWorker: undefined });
    await recoverStaleBundle('chunk_load_failure');
    expect(sessionStorage.getItem(STALE_RECOVERY_FLAG)).toBeNull();

    vi.stubGlobal('navigator', {
      onLine: true,
      serviceWorker: { getRegistrations: vi.fn().mockResolvedValue([{ unregister }]) },
    });
    expect(await recoverStaleBundle('chunk_load_failure')).toBe(true);
  });

  it('captures a telemetry event with the reason', async () => {
    await recoverStaleBundle('boot_version_mismatch');
    expect(capture).toHaveBeenCalledWith(
      'pwa_stale_recovery',
      expect.objectContaining({ reason: 'boot_version_mismatch' })
    );
  });

  it('says if the page had a service worker, which a first visit gets late', async () => {
    await recoverStaleBundle('chunk_load_failure');
    expect(capture.mock.lastCall?.[1]).toMatchObject({ controlled: false });

    simulateReload();
    vi.stubGlobal('navigator', {
      onLine: true,
      serviceWorker: { controller: {}, getRegistrations: vi.fn().mockResolvedValue([]) },
    });
    await recoverStaleBundle('chunk_load_failure', { force: true });
    expect(capture.mock.lastCall?.[1]).toMatchObject({ controlled: true });
  });

  it('stores waiting edits before it drops the files and reloads', async () => {
    const order: string[] = [];
    cacheDelete.mockImplementationOnce(() => {
      order.push('files');
      return Promise.resolve(true);
    });
    reload.mockImplementationOnce(() => order.push('reload'));
    const done = saveBeforeReload(async () => {
      await new Promise((resolve) => setTimeout(resolve, 5));
      order.push('saved');
      done();
      return true;
    });

    await recoverStaleBundle('chunk_load_failure');
    expect(order).toEqual(['saved', 'files', 'reload']);
  });

  it('stores an edit that is made while the files are dropped', async () => {
    let edits = 0;
    const stored = vi.fn();
    saveBeforeReload(() => {
      if (edits === 0) return null;
      edits = 0;
      stored();
      return Promise.resolve(true);
    });
    unregister.mockImplementationOnce(async () => (edits = 1) > 0);
    reload.mockImplementationOnce(() => expect(stored).toHaveBeenCalledOnce());

    expect(await recoverStaleBundle('chunk_load_failure')).toBe(true);
    expect(reload).toHaveBeenCalledOnce();
  });

  it('stays, and can recover later, when that edit cannot be stored', async () => {
    unregister.mockImplementationOnce(async () => {
      saveBeforeReload(async () => false);
      return true;
    });

    expect(await recoverStaleBundle('chunk_load_failure')).toBe(false);
    expect(reload).not.toHaveBeenCalled();

    _resetSaversForTests();
    expect(await recoverStaleBundle('chunk_load_failure')).toBe(true);
  });

  it('keeps the files and the page when the caller no longer wants the reload', async () => {
    let wanted = true;
    fetchMock.mockImplementationOnce(async () => {
      wanted = false;
      return new Response('{}');
    });
    expect(await recoverStaleBundle('plan_link_version', { isWanted: () => wanted })).toBe(false);
    expect(cacheDelete).not.toHaveBeenCalled();
    expect(reload).not.toHaveBeenCalled();
    expect(sessionStorage.getItem(STALE_RECOVERY_FLAG)).toBeNull();
  });

  it('stays when the caller stops wanting the reload while the files are dropped', async () => {
    let wanted = true;
    unregister.mockImplementationOnce(async () => {
      wanted = false;
      return true;
    });
    expect(await recoverStaleBundle('plan_link_version', { isWanted: () => wanted })).toBe(false);
    expect(reload).not.toHaveBeenCalled();
    expect(sessionStorage.getItem(STALE_RECOVERY_FLAG)).toBeNull();
  });

  it('still reloads for a second caller when the first one no longer wants it', async () => {
    const answers = await Promise.all([
      recoverStaleBundle('plan_link_version', { isWanted: () => false }),
      recoverStaleBundle('chunk_load_failure'),
    ]);
    expect(answers).toEqual([false, true]);
    expect(reload).toHaveBeenCalledOnce();
  });

  it('offers no retry for a reload that the caller no longer wants', async () => {
    fetchMock.mockRejectedValueOnce(new Error('no server'));
    const options = { offerRetry: true, isWanted: () => false };
    expect(await recoverStaleBundle('plan_link_version', options)).toBe(false);
    expect(useToastStore.getState().toasts).toEqual([]);
  });

  it('keeps the files when the connection drops while an edit is stored', async () => {
    const done = saveBeforeReload(async () => {
      Object.assign(navigator, { onLine: false });
      done();
      return true;
    });

    expect(await recoverStaleBundle('chunk_load_failure')).toBe(false);
    expect(cacheDelete).not.toHaveBeenCalled();
    expect(unregister).not.toHaveBeenCalled();
    expect(reload).not.toHaveBeenCalled();
  });

  describe('with an edit that cannot be stored', () => {
    const asks = (): boolean => {
      const event = new Event('beforeunload', { cancelable: true });
      window.dispatchEvent(event);
      return event.defaultPrevented;
    };

    beforeEach(() => {
      saveBeforeReload(async () => false);
    });

    it('does not reload by itself, and can do so later', async () => {
      const answers = await Promise.all([
        recoverStaleBundle('chunk_load_failure'),
        recoverStaleBundle('chunk_load_failure'),
      ]);

      expect(answers).toEqual([false, false]);
      expect(reload).not.toHaveBeenCalled();
      expect(cacheDelete).not.toHaveBeenCalled();

      _resetSaversForTests();
      expect(await recoverStaleBundle('chunk_load_failure')).toBe(true);
    });

    it.each([true, false])(
      'asks once before a reload that the person starts, online: %s',
      async (onLine) => {
        vi.stubGlobal('navigator', { onLine, serviceWorker: undefined });
        const asked: boolean[] = [];
        reload.mockImplementationOnce(() => asked.push(asks(), asks()));

        reloadApp('panel_retry');

        await vi.waitFor(() => expect(asked).toEqual([true, false]));
      }
    );
  });

  it('reports a recovery already running in this page as started, without a second reload', async () => {
    // Two lazy chunks miss in the same gap: the second must wait for the reload
    // the first started, not fall through to an error boundary.
    const [first, second] = await Promise.all([
      recoverStaleBundle('chunk_load_failure'),
      recoverStaleBundle('chunk_load_failure'),
    ]);

    expect(first).toBe(true);
    expect(second).toBe(true);
    expect(reload).toHaveBeenCalledTimes(1);
    expect(unregister).toHaveBeenCalledTimes(2);
  });

  it('declines after a reload that landed on the same build (guards against reload loops)', async () => {
    expect(await recoverStaleBundle('first')).toBe(true);
    simulateReload();

    expect(await recoverStaleBundle('second')).toBe(false);
    expect(reload).not.toHaveBeenCalled();
    expect(sessionStorage.getItem(STALE_RECOVERY_FLAG)).not.toBeNull();
  });

  it('recovers again once the reload landed on a newer build', async () => {
    sessionStorage.setItem(STALE_RECOVERY_FLAG, JSON.stringify({ sha: 'old-sha', at: Date.now() }));

    expect(await recoverStaleBundle('chunk_load_failure')).toBe(true);
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it('ignores a guard written in the old timestamp-only format', async () => {
    sessionStorage.setItem(STALE_RECOVERY_FLAG, Date.now().toString());

    expect(await recoverStaleBundle('chunk_load_failure')).toBe(true);
  });

  it('lets the same build recover again once the guard window has passed', async () => {
    vi.useFakeTimers();
    expect(await recoverStaleBundle('first')).toBe(true);
    simulateReload();

    vi.advanceTimersByTime(9 * 60 * 1000);
    expect(await recoverStaleBundle('second')).toBe(false);

    vi.advanceTimersByTime(2 * 60 * 1000);
    expect(await recoverStaleBundle('third')).toBe(true);
  });

  it('ends the in-flight state when a cancelled reload leaves the page alive', async () => {
    vi.useFakeTimers();
    expect(await recoverStaleBundle('first')).toBe(true);
    expect(await recoverStaleBundle('waits')).toBe(true);

    vi.advanceTimersByTime(RELOAD_GRACE_MS);
    expect(await recoverStaleBundle('guarded')).toBe(false);

    vi.advanceTimersByTime(10 * 60 * 1000);
    expect(await recoverStaleBundle('later')).toBe(true);
    expect(reload).toHaveBeenCalledTimes(2);
  });
});

describe('while the page leaves for another address', () => {
  const leave = (): boolean =>
    window.dispatchEvent(new Event('beforeunload', { cancelable: true }));
  const leaveDuringLoad = (): void => {
    void watchLeaving(Promise.resolve());
    leave();
  };
  const stopNavigation = (event: Event): void => event.preventDefault();

  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(async () => {
    await vi.advanceTimersByTimeAsync(2 * RELOAD_GRACE_MS);
  });

  it('drops nothing and does not reload', async () => {
    leaveDuringLoad();
    void recoverStaleBundle('chunk_load_failure');

    await vi.advanceTimersByTimeAsync(RELOAD_GRACE_MS - 1);
    expect(fetchMock).not.toHaveBeenCalled();
    expect(cacheDelete).not.toHaveBeenCalled();
    expect(unregister).not.toHaveBeenCalled();
    expect(reload).not.toHaveBeenCalled();
    expect(sessionStorage.getItem(STALE_RECOVERY_FLAG)).toBeNull();
  });

  it('recovers once the page has stayed', async () => {
    leaveDuringLoad();
    const recovery = recoverStaleBundle('chunk_load_failure');

    await vi.advanceTimersByTimeAsync(RELOAD_GRACE_MS + 1);
    expect(await recovery).toBe(true);
    expect(unregister).toHaveBeenCalledTimes(2);
    expect(reload).toHaveBeenCalledOnce();
  });

  it('counts the wait from the last link', async () => {
    leaveDuringLoad();
    void recoverStaleBundle('chunk_load_failure');
    await vi.advanceTimersByTimeAsync(RELOAD_GRACE_MS - 1);
    leave();

    await vi.advanceTimersByTimeAsync(RELOAD_GRACE_MS - 1);
    expect(reload).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(2);
    expect(reload).toHaveBeenCalledOnce();
  });

  it('asks the server again when the click stopped the first question', async () => {
    fetchMock.mockImplementationOnce(async () => {
      leave();
      throw new TypeError('Load failed');
    });
    const recovery = recoverStaleBundle('chunk_load_failure');

    await vi.advanceTimersByTimeAsync(RELOAD_GRACE_MS - 1);
    expect(cacheDelete).not.toHaveBeenCalled();
    expect(reload).not.toHaveBeenCalled();

    await vi.advanceTimersByTimeAsync(2);
    expect(await recovery).toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(reload).toHaveBeenCalledOnce();
  });

  it('holds the reload for a click that comes while the files are dropped', async () => {
    unregister.mockImplementationOnce(async () => leave());
    void recoverStaleBundle('chunk_load_failure');

    await vi.advanceTimersByTimeAsync(RELOAD_GRACE_MS - 1);
    expect(unregister).toHaveBeenCalled();
    expect(reload).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(2);
    expect(reload).toHaveBeenCalledOnce();
  });

  it('stays without a network after the files are dropped, and recovers with one', async () => {
    unregister.mockImplementationOnce(async () => leave());
    const recovery = recoverStaleBundle('chunk_load_failure');
    await vi.advanceTimersByTimeAsync(RELOAD_GRACE_MS - 1);
    expect(unregister).toHaveBeenCalledTimes(2);
    Object.assign(navigator, { onLine: false });

    await vi.advanceTimersByTimeAsync(RELOAD_GRACE_MS);
    expect(await recovery).toBe(false);
    expect(reload).not.toHaveBeenCalled();
    expect(sessionStorage.getItem(STALE_RECOVERY_FLAG)).toBeNull();

    Object.assign(navigator, { onLine: true });
    expect(await recoverStaleBundle('chunk_load_failure')).toBe(true);
    expect(reload).toHaveBeenCalledOnce();
  });

  it.each([
    ['a link to another page', '<a href="/docs/"><b>Docs</b></a>', false, 0],
    ['a link that the app handles', '<a href="/designer"><b>Bins</b></a>', true, 1],
    ['a link to a new tab', '<a href="/docs/" target="_blank"><b>Docs</b></a>', false, 1],
    ['a link to a part of this page', '<a href="#grid"><b>Grid</b></a>', false, 1],
    ['a file link', '<a href="/bin.stl" download><b>File</b></a>', false, 1],
    ['a button', '<button><b>Add</b></button>', false, 1],
  ])('without beforeunload, as on an iPhone: %s', async (_name, html, isHandled, reloads) => {
    document.body.innerHTML = html;
    if (isHandled) document.body.firstElementChild?.addEventListener('click', stopNavigation);
    window.addEventListener('click', stopNavigation, { once: true });
    document
      .querySelector('b')
      ?.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
    document.body.innerHTML = '';
    void recoverStaleBundle('chunk_load_failure');

    await vi.advanceTimersByTimeAsync(RELOAD_GRACE_MS - 1);
    expect(reload).toHaveBeenCalledTimes(reloads);
    await vi.advanceTimersByTimeAsync(2);
    expect(reload).toHaveBeenCalledOnce();
  });

  it('does not hold a reload that the person starts', async () => {
    leaveDuringLoad();
    void recoverStaleBundle('chunk_load_failure');
    reloadApp('panel_retry');

    await vi.advanceTimersByTimeAsync(0);
    expect(reload).toHaveBeenCalledOnce();
  });
});

describe('the server check', () => {
  const noAnswer = (): Promise<Response> => Promise.reject(new TypeError('Failed to fetch'));

  function expectAppKept(): void {
    expect(cacheDelete).not.toHaveBeenCalled();
    expect(unregister).not.toHaveBeenCalled();
    expect(reload).not.toHaveBeenCalled();
  }

  it('asks for a file that no cache holds before it drops the files', async () => {
    fetchMock.mockImplementationOnce(async () => {
      expectAppKept();
      return new Response('{}');
    });

    expect(await recoverStaleBundle('chunk_load_failure')).toBe(true);
    expect(fetchMock).toHaveBeenCalledExactlyOnceWith(
      '/version.json',
      expect.objectContaining({ cache: 'no-store' })
    );
    expect(unregister).toHaveBeenCalledTimes(2);
    expect(reload).toHaveBeenCalledOnce();
  });

  it('keeps the app when the server does not answer, and can recover later', async () => {
    fetchMock.mockImplementationOnce(noAnswer);

    expect(await recoverStaleBundle('chunk_load_failure')).toBe(false);
    expectAppKept();
    expect(sessionStorage.getItem(STALE_RECOVERY_FLAG)).toBeNull();
    expect(useToastStore.getState().toasts).toEqual([]);

    expect(await recoverStaleBundle('chunk_load_failure')).toBe(true);
    expect(reload).toHaveBeenCalledOnce();
  });

  describe.each([
    ['gets an answer', async (): Promise<Response> => new Response('{}')],
    ['fails', noAnswer],
  ])('when the network goes away and the question %s', (_name, answer) => {
    beforeEach(() => {
      fetchMock.mockImplementationOnce(() => {
        Object.assign(navigator, { onLine: false });
        return answer();
      });
    });

    it('keeps the app, and can recover later', async () => {
      expect(await recoverStaleBundle('chunk_load_failure')).toBe(false);
      expectAppKept();
      expect(sessionStorage.getItem(STALE_RECOVERY_FLAG)).toBeNull();

      Object.assign(navigator, { onLine: true });
      expect(await recoverStaleBundle('chunk_load_failure')).toBe(true);
    });

    it('offers a retry for a caller that shows nothing', async () => {
      expect(await recoverStaleBundle('plan_link_version', { offerRetry: true })).toBe(true);
      expectAppKept();
      expect(useToastStore.getState().toasts).toHaveLength(1);
    });

    it('reloads from the stored files when the person asked for it', async () => {
      expect(await recoverStaleBundle('panel_retry', { force: true })).toBe(true);
      expect(cacheDelete).not.toHaveBeenCalled();
      expect(unregister).not.toHaveBeenCalled();
      expect(reload).toHaveBeenCalledOnce();
    });
  });

  it('gives up on a server that never answers', async () => {
    const timeout = vi.spyOn(AbortSignal, 'timeout').mockReturnValueOnce(AbortSignal.abort());
    fetchMock.mockImplementationOnce(async (_url, init) => {
      init?.signal?.throwIfAborted();
      return new Response('{}');
    });

    expect(await recoverStaleBundle('chunk_load_failure')).toBe(false);
    timeout.mockRestore();
    expectAppKept();
  });

  it.each([
    [503, false],
    [403, true],
    [404, true],
  ])('takes status %i as an answer: %s', async (status, answers) => {
    fetchMock.mockImplementationOnce(async () => new Response(null, { status }));
    expect(await recoverStaleBundle('chunk_load_failure')).toBe(answers);
  });

  it('tells the person for a caller that shows nothing, also when it joins another one', async () => {
    fetchMock.mockImplementationOnce(noAnswer);

    const answers = await Promise.all([
      recoverStaleBundle('chunk_load_failure'),
      recoverStaleBundle('plan_link_version', { offerRetry: true }),
    ]);

    expect(answers).toEqual([false, true]);
    expectAppKept();
    const { toasts } = useToastStore.getState();
    expect(toasts).toHaveLength(1);

    await recoverStaleBundle('guard');
    simulateReload();
    void toasts[0].action?.onClick();
    await vi.waitFor(() => expect(reload).toHaveBeenCalledOnce());
  });

  it('tells the person at once when a check for the same failure just got no answer', async () => {
    vi.useFakeTimers();
    fetchMock.mockImplementation(noAnswer);
    expect(await recoverStaleBundle('chunk_load_failure')).toBe(false);

    expect(await recoverStaleBundle('background_mount_chunk_load', { offerRetry: true })).toBe(
      true
    );
    expect(fetchMock).toHaveBeenCalledOnce();
    expect(useToastStore.getState().toasts).toHaveLength(1);

    vi.advanceTimersByTime(1_000);
    await recoverStaleBundle('background_mount_chunk_load', { offerRetry: true });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('forgets that the server did not answer once a recovery starts', async () => {
    fetchMock.mockImplementationOnce(noAnswer);
    expect(await recoverStaleBundle('first')).toBe(false);
    expect(await recoverStaleBundle('second')).toBe(true);

    expect(await recoverStaleBundle('third', { offerRetry: true })).toBe(true);
    expect(useToastStore.getState().toasts).toEqual([]);
  });

  it('shows no message when the guard is what stops the recovery', async () => {
    await recoverStaleBundle('first');
    simulateReload();

    expect(await recoverStaleBundle('second', { offerRetry: true })).toBe(false);
    expect(useToastStore.getState().toasts).toEqual([]);
  });

  it('tells a person who asked for the reload, and tries again from the message', async () => {
    fetchMock.mockImplementationOnce(noAnswer);

    reloadApp('dialog_chunk_load:HelpModal', { dropWasmCache: true });
    await vi.waitFor(() => expect(useToastStore.getState().toasts).toHaveLength(1));
    expectAppKept();
    const [toast] = useToastStore.getState().toasts;
    expect(toast).toMatchObject({
      message: 'The server does not answer. Check your connection, then try again.',
      duration: 0,
    });

    void toast.action?.onClick();
    await vi.waitFor(() => expect(reload).toHaveBeenCalledOnce());
    expect(cacheDelete).toHaveBeenCalledWith('wasm-binaries');
  });
});

describe('isChunkLoadError', () => {
  it.each([
    'Failed to fetch dynamically imported module: https://x/assets/a.js',
    'error loading dynamically imported module: https://x/assets/a.js',
    'Importing a module script failed.',
  ])('matches %s', (message) => {
    expect(isChunkLoadError(new Error(message))).toBe(true);
  });

  it.each(['t', '$a', 'useLayoutStore'])(
    'matches the Safari error for a file that does not export %s',
    (name) => {
      expect(
        isChunkLoadError(new SyntaxError(`Importing binding name '${name}' is not found.`))
      ).toBe(true);
    }
  );

  it.each([
    new SyntaxError('Unexpected end of JSON input'),
    new SyntaxError("Unexpected token '<'"),
    new SyntaxError("Importing binding name 't' cannot be resolved by star export entries."),
    new Error("Importing binding name 't' is not found."),
  ])('rejects $name: $message', (error) => {
    expect(isChunkLoadError(error)).toBe(false);
  });

  it('rejects an unrelated error and a non-error value', () => {
    expect(isChunkLoadError(new Error('Failed to fetch'))).toBe(false);
    expect(isChunkLoadError('error loading dynamically imported module')).toBe(false);
    expect(isChunkLoadError(null)).toBe(false);
  });
});

describe('recoverStaleBundle with force', () => {
  it('ignores the once-per-session guard so a user can always retry the reload', async () => {
    // Spend the automatic guard, as the first chunk miss would.
    await recoverStaleBundle('chunk_load_failure');
    reload.mockClear();

    expect(await recoverStaleBundle('error_boundary_chunk_load', { force: true })).toBe(true);
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it('reloads even offline, since the user asked for it', async () => {
    vi.stubGlobal('navigator', {
      onLine: false,
      serviceWorker: { getRegistrations: vi.fn().mockResolvedValue([{ unregister }]) },
    });

    expect(await recoverStaleBundle('error_boundary_chunk_load', { force: true })).toBe(true);
    expect(reload).toHaveBeenCalledTimes(1);
    expect(unregister).not.toHaveBeenCalled();
    expect(cacheDelete).not.toHaveBeenCalled();
  });

  it('does not reload without a network once the files are gone, also on a retry', async () => {
    unregister.mockImplementationOnce(async () => {
      saveBeforeReload(async () => false);
      Object.assign(navigator, { onLine: false });
      return true;
    });

    expect(await recoverStaleBundle('panel_retry', { force: true })).toBe(false);
    expect(await recoverStaleBundle('panel_retry', { force: true })).toBe(false);
    expect(reload).not.toHaveBeenCalled();
    expect(useToastStore.getState().toasts).toHaveLength(1);
    const leaveLater = new Event('beforeunload', { cancelable: true });
    window.dispatchEvent(leaveLater);
    expect(leaveLater.defaultPrevented).toBe(false);

    Object.assign(navigator, { onLine: true });
    expect(await recoverStaleBundle('panel_retry', { force: true })).toBe(true);
    expect(reload).toHaveBeenCalledOnce();
  });

  it('drops the wasm cache when the caller asks (a full get-latest reload)', async () => {
    await recoverStaleBundle('error_boundary_chunk_load', { force: true, dropWasmCache: true });
    expect(cacheDelete).toHaveBeenCalledWith('gridfinity-v1-precache-abc');
    expect(cacheDelete).toHaveBeenCalledWith('wasm-binaries');
  });

  it('marks the telemetry event as forced', async () => {
    await recoverStaleBundle('error_boundary_chunk_load', { force: true });
    expect(capture).toHaveBeenCalledWith(
      'pwa_stale_recovery',
      expect.objectContaining({ reason: 'error_boundary_chunk_load', forced: true })
    );
  });
});

describe('reloadApp', () => {
  it('drops the old bundle first, past the guard, when the browser is online', async () => {
    await recoverStaleBundle('first');
    simulateReload();
    unregister.mockClear();

    reloadApp('dialog_chunk_load:HelpModal');
    await vi.waitFor(() => expect(reload).toHaveBeenCalledOnce());
    expect(unregister).toHaveBeenCalledTimes(2);
    expect(capture).toHaveBeenLastCalledWith(
      'pwa_stale_recovery',
      expect.objectContaining({ reason: 'dialog_chunk_load:HelpModal', forced: true })
    );
  });

  it('runs `onReload` only right before a reload, also one from the message', async () => {
    const onReload = vi.fn(() => expect(reload).not.toHaveBeenCalled());
    fetchMock.mockRejectedValueOnce(new TypeError('Failed to fetch'));
    expect(await reloadApp('panel_retry', { onReload })).toBe(false);
    expect(onReload).not.toHaveBeenCalled();

    void useToastStore.getState().toasts[0].action?.onClick();
    await vi.waitFor(() => expect(reload).toHaveBeenCalledOnce());
    expect(onReload).toHaveBeenCalledOnce();
  });

  it('answers that a reload started', async () => {
    expect(await reloadApp('panel_retry')).toBe(true);
    expect(reload).toHaveBeenCalledOnce();
  });

  it('keeps the service worker and its files offline, which only they can serve', async () => {
    vi.stubGlobal('navigator', {
      onLine: false,
      serviceWorker: { getRegistrations: vi.fn().mockResolvedValue([{ unregister }]) },
    });
    reloadApp('dialog_chunk_load:HelpModal');
    await vi.waitFor(() => expect(reload).toHaveBeenCalledOnce());
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(unregister).not.toHaveBeenCalled();
    expect(cacheDelete).not.toHaveBeenCalled();
  });

  it('keeps the files when the connection drops while the edits are stored', async () => {
    const done = saveBeforeReload(async () => {
      Object.assign(navigator, { onLine: false });
      done();
      return true;
    });

    reloadApp('dialog_chunk_load:HelpModal');
    await vi.waitFor(() => expect(reload).toHaveBeenCalledOnce());
    expect(unregister).not.toHaveBeenCalled();
    expect(cacheDelete).not.toHaveBeenCalled();
  });

  it('stores waiting edits first, also offline', async () => {
    vi.stubGlobal('navigator', { onLine: false, serviceWorker: undefined });
    let finish = (_isStored: boolean): void => {};
    reloadAfter('design:1', new Promise((resolve) => (finish = resolve)));

    reloadApp('dialog_chunk_load:HelpModal');
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(reload).not.toHaveBeenCalled();

    finish(true);
    await vi.waitFor(() => expect(reload).toHaveBeenCalledOnce());
  });
});
