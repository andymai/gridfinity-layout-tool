import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  filterExceptionForPosthog,
  resetSessionCaptureCounts,
  shouldIgnoreError,
} from './errorFilters';
import { abandon } from '@/shared/utils/abandon';
import { MissingDatabaseError } from '@/shared/utils/missingDatabase';
import type * as DetectWebGL from '@/shared/webgl/detectWebGL';

const { detectWebGL } = vi.hoisted(() => ({ detectWebGL: vi.fn() }));
vi.mock('@/shared/webgl/detectWebGL', async (importOriginal) => ({
  ...(await importOriginal<typeof DetectWebGL>()),
  detectWebGL,
}));

beforeEach(() => {
  // Default to "available" so non-WebGL cases behave normally.
  detectWebGL.mockReturnValue({ available: true });
  resetSessionCaptureCounts();
});

describe('shouldIgnoreError — message patterns', () => {
  it.each([
    'Error: No Listener: tabs:outgoing.message.ready',
    'No Listener: tabs:incoming.foo',
    'Invalid call to runtime.sendMessage(). Tab not found.',
    // A Safari Web Extension's own storage call failing
    'Invalid call to browser.storage.local.set(). Exceeded storage quota.',
    'Invalid call to browser.storage.local.set(). Disk I/O error.',
    'Extension context invalidated.',
    'Script error.',
    'Script error',
    'ResizeObserver loop limit exceeded',
    'ResizeObserver loop completed with undelivered notifications.',
    // Firefox-for-iOS injected `__firefox__` global / Reader-mode noise
    "ReferenceError: Can't find variable: __firefox__",
    "TypeError: undefined is not an object (evaluating 'window.__firefox__.reader')",
    // iOS in-app browser (WKWebView) bridge-script injection
    "TypeError: undefined is not an object (evaluating 'top.webkit.messageHandlers.foregroundToBackground.postMessage')",
    "TypeError: undefined is not an object (evaluating 'window.webkit.messageHandlers.handler.postMessage')",
    // A crypto-wallet extension's injected `window.ethereum` script
    "TypeError: undefined is not an object (evaluating 'window.ethereum.selectedAddress = undefined')",
    // A writing-assistant extension's own RPC timeouts, rejected as bare strings
    'Non-Error promise rejection captured with value: Request timeout lettersVoicesDistributor.getValue',
    'Non-Error promise rejection captured with value: Request timeout getDictionariesByLanguageId',
    // A Safari extension's plain-object rejection, posthog-js's object wording
    "'TimeoutError' captured as exception with message: 'operation timed out'",
    // Microsoft's link scanner rejecting from its automation bridge
    'Non-Error promise rejection captured with value: Object Not Found Matching Id:14, MethodName:simulateEvent, ParamCount:1',
  ])('ignores %j', (msg) => {
    expect(shouldIgnoreError(msg)).toBe(true);
  });

  it.each([
    'Cannot read properties of null (reading addEventListener)',
    'Error creating WebGL context',
    'Failed to fetch dynamically imported module',
    'TypeError: foo is not a function',
    'Non-Error promise rejection captured with value: Request timeout after 30s',
    "'TimeoutError' captured as exception with message: 'operation timed out after 30s'",
    "TypeError: undefined is not an object (evaluating 'config.ethereum.rpcUrl')",
    'Invalid call to browserStorage.set()',
    'Object Not Found Matching Id:14 in the layout library',
  ])('does NOT ignore real app error %j', (msg) => {
    expect(shouldIgnoreError(msg)).toBe(false);
  });

  it('ignores empty / undefined message safely', () => {
    expect(shouldIgnoreError(null)).toBe(false);
    expect(shouldIgnoreError(undefined)).toBe(false);
    expect(shouldIgnoreError('')).toBe(false);
  });
});

describe('shouldIgnoreError — source patterns', () => {
  it.each([
    'chrome-extension://abc123/content.js',
    'moz-extension://uuid/script.js',
    'safari-web-extension://abc/foo.js',
    'safari-extension://abc/foo.js',
    // A Safari extension packaged inside a macOS app bundle (e.g. PayPal Honey)
    // injects from a `file://` path, not an extension scheme.
    'file:///Applications/PayPal Honey.app/Contents/PlugIns/Extension.appex/Contents/Resources/Honey.safariextension/h0.js',
    'webkit-masked-url://hidden/',
  ])('ignores %j', (source) => {
    expect(shouldIgnoreError('TypeError: x', source)).toBe(true);
  });

  it('does NOT ignore app sources', () => {
    expect(shouldIgnoreError('TypeError: x', '/assets/main-abc.js')).toBe(false);
    expect(shouldIgnoreError('TypeError: x', 'https://gridfinitylayouttool.com/foo.js')).toBe(
      false
    );
    // A local dev `file://` stack is not an extension and stays reportable.
    expect(shouldIgnoreError('TypeError: x', 'file:///Users/dev/gridfinity/src/main.ts')).toBe(
      false
    );
  });
});

describe('filterExceptionForPosthog', () => {
  it('passes non-$exception events through unchanged', () => {
    const e = {
      event: '$pageview',
      properties: { url: '/baseplate', $exception_list: undefined },
    };
    expect(filterExceptionForPosthog(e)).toBe(e);
  });

  it('drops $exception events whose $exception_list value matches a filter', () => {
    const e = {
      event: '$exception',
      properties: {
        $exception_list: [{ value: 'No Listener: tabs:outgoing.message.ready' }],
      },
    };
    expect(filterExceptionForPosthog(e)).toBeNull();
  });

  it('drops $exception events using $exception_values fallback', () => {
    const e = {
      event: '$exception',
      properties: { $exception_values: ['Invalid call to runtime.sendMessage(). Tab not found.'] },
    };
    expect(filterExceptionForPosthog(e)).toBeNull();
  });

  it('passes $exception events for real app errors through', () => {
    const e = {
      event: '$exception',
      properties: {
        $exception_list: [{ value: 'Cannot read properties of null (reading foo)' }],
      },
    };
    expect(filterExceptionForPosthog(e)).toBe(e);
  });

  it('keeps $exception when only a non-primary cause matches a filter', () => {
    // Real app error wraps an extension error as Error.cause — keep the event,
    // since the user-visible failure is the primary (app) error.
    const e = {
      event: '$exception',
      properties: {
        $exception_list: [
          { value: 'TypeError: appCode is undefined' },
          { value: 'No Listener: tabs:outgoing.message.ready' },
        ],
      },
    };
    expect(filterExceptionForPosthog(e)).toBe(e);
  });
});

describe('filterExceptionForPosthog — bridge cancellations', () => {
  it('drops a superseded export rejection', () => {
    const e = {
      event: '$exception',
      properties: { $exception_list: [{ value: 'Export superseded' }] },
    };
    expect(filterExceptionForPosthog(e)).toBeNull();
  });

  it('drops a cancelled generation rejection', () => {
    const e = {
      event: '$exception',
      properties: { $exception_values: ['Generation cancelled'] },
    };
    expect(filterExceptionForPosthog(e)).toBeNull();
  });

  it('keeps a real error that merely mentions the cancellation phrase', () => {
    const e = {
      event: '$exception',
      properties: {
        $exception_list: [{ value: 'Export superseded by an unexpected worker state' }],
      },
    };
    expect(filterExceptionForPosthog(e)).toBe(e);
  });
});

describe('filterExceptionForPosthog — WebGL context-creation dedupe', () => {
  it('pins a stable fingerprint so all variants group into one issue', () => {
    const e = {
      event: '$exception',
      properties: { $exception_list: [{ value: 'Error creating WebGL context.' }] },
    };
    const result = filterExceptionForPosthog(e);
    expect(result).toBe(e);
    expect(result?.properties?.$exception_fingerprint).toBe('webgl-context-creation-failed');
  });

  it('keeps the fingerprint stable across different stacks/mount sites', () => {
    const designer = filterExceptionForPosthog({
      event: '$exception',
      properties: { $exception_values: ['Error creating WebGL context'] },
    });
    resetSessionCaptureCounts();
    const baseplate = filterExceptionForPosthog({
      event: '$exception',
      properties: { $exception_values: ['Error creating WebGL context (designer canvas)'] },
    });
    expect(designer?.properties?.$exception_fingerprint).toBe(
      baseplate?.properties?.$exception_fingerprint
    );
  });

  it("groups the precision null read into the same issue, in every engine's wording", () => {
    const wordings = [
      "null is not an object (evaluating 'e.getShaderPrecisionFormat(e.VERTEX_SHADER,e.HIGH_FLOAT).precision')",
      'e.getShaderPrecisionFormat(...) is null',
    ];
    for (const value of wordings) {
      resetSessionCaptureCounts();
      const result = filterExceptionForPosthog({
        event: '$exception',
        properties: { $exception_list: [{ type: 'TypeError', value }] },
      });
      expect(result?.properties?.$exception_fingerprint).toBe('webgl-context-creation-failed');
    }
    resetSessionCaptureCounts();
    const v8 = filterExceptionForPosthog({
      event: '$exception',
      properties: {
        $exception_list: [
          {
            type: 'TypeError',
            value: "Cannot read properties of null (reading 'precision')",
            stacktrace: { frames: [{ filename: '/assets/three-render-CAmUYNoO.js' }] },
          },
        ],
      },
    });
    expect(v8?.properties?.$exception_fingerprint).toBe('webgl-context-creation-failed');
  });

  it("groups WebKit's lost-context shaderSource throw into the same issue", () => {
    const result = filterExceptionForPosthog({
      event: '$exception',
      properties: {
        $exception_list: [
          {
            type: 'TypeError',
            value:
              "Argument 1 ('shader') to WebGL2RenderingContext.shaderSource must be an instance of WebGLShader",
          },
        ],
      },
    });
    expect(result?.properties?.$exception_fingerprint).toBe('webgl-context-creation-failed');
  });

  it('leaves an unrelated precision null read with its own grouping', () => {
    const result = filterExceptionForPosthog({
      event: '$exception',
      properties: {
        $exception_list: [
          {
            type: 'TypeError',
            value: "Cannot read properties of null (reading 'precision')",
            stacktrace: { frames: [{ filename: '/assets/index-abc.js' }] },
          },
        ],
      },
    });
    expect(result?.properties?.$exception_fingerprint).toBeUndefined();
  });

  it('drops the burst once detection has been flipped to unavailable', () => {
    detectWebGL.mockReturnValue({ available: false, reason: 'context-failed' });
    const e = {
      event: '$exception',
      properties: { $exception_list: [{ value: 'Error creating WebGL context.' }] },
    };
    expect(filterExceptionForPosthog(e)).toBeNull();
  });

  const uncaughtShaderLoss = (): Parameters<typeof filterExceptionForPosthog>[0] => ({
    event: '$exception',
    properties: {
      $exception_list: [
        {
          type: 'TypeError',
          value:
            "Argument 1 ('shader') to WebGL2RenderingContext.shaderSource must be an instance of WebGLShader",
          stacktrace: { frames: [{ filename: '/assets/three-render-B7PdRkXm.js', in_app: false }] },
        },
      ],
    },
  });

  it('reports an uncaught lost-context throw once while detection still reads available', () => {
    expect(filterExceptionForPosthog(uncaughtShaderLoss())).not.toBeNull();
    for (let frame = 0; frame < 20; frame++) {
      expect(filterExceptionForPosthog(uncaughtShaderLoss())).toBeNull();
    }
  });

  it("keeps the boundary's own capture after an uncaught throw", () => {
    filterExceptionForPosthog(uncaughtShaderLoss());
    const fallbackShown = {
      event: '$exception',
      properties: {
        boundary: 'webgl',
        $exception_list: [{ type: 'Error', value: 'WebGL context lost and not restored' }],
      },
    };
    const result = filterExceptionForPosthog(fallbackShown);
    expect(result).toBe(fallbackShown);
    expect(result?.properties?.$exception_fingerprint).toBe('webgl-context-creation-failed');
  });

  it('does not fingerprint unrelated errors', () => {
    const e = {
      event: '$exception',
      properties: { $exception_list: [{ value: 'TypeError: foo is not a function' }] },
    };
    const result = filterExceptionForPosthog(e);
    expect(result).toBe(e);
    expect(result?.properties?.$exception_fingerprint).toBeUndefined();
  });
});

describe('filterExceptionForPosthog — chunk-load dedupe', () => {
  const fingerprintOf = (value: string): unknown =>
    filterExceptionForPosthog({
      event: '$exception',
      properties: { $exception_list: [{ value }] },
    })?.properties?.$exception_fingerprint;

  it.each([
    [
      'Chrome',
      'TypeError: Failed to fetch dynamically imported module: https://gridfinitylayouttool.com/assets/baseplate-CbgQ-55M.js',
    ],
    [
      'Firefox',
      'TypeError: error loading dynamically imported module: https://gridfinitylayouttool.com/assets/baseplate-CbgQ-55M.js',
    ],
    ['Safari', 'TypeError: Importing a module script failed.'],
  ])('pins the %s wording to one fingerprint', (_engine, value) => {
    expect(fingerprintOf(value)).toBe('chunk-load-failed');
  });

  describe('generation worker resets', () => {
    it.each([
      [
        'timeout reset',
        'Error: Worker was reset after a generation timeout',
        'generation-worker-timeout',
      ],
      ['bare reset', 'Error: Worker was reset', 'generation-worker-reset'],
    ])('pins the %s wording to a stable fingerprint', (_kind, value, expected) => {
      expect(fingerprintOf(value)).toBe(expected);
    });
  });

  it('groups across deploys, whose chunk hash and route differ', () => {
    const first = fingerprintOf(
      'Failed to fetch dynamically imported module: https://x/assets/baseplate-AAA.js'
    );
    // The once-per-session gate would mute the second capture; reset so this
    // test only observes the fingerprint pinning.
    resetSessionCaptureCounts();
    const second = fingerprintOf(
      'Failed to fetch dynamically imported module: https://x/assets/designer-ZZZZZZZZ.js'
    );
    expect(first).toBe(second);
  });

  it('leaves a bare network failure alone, which is not necessarily a chunk', () => {
    // `isStaleAssetError` may answer for these because it is only ever asked
    // about a failed kernel load. This hook sees every exception, so matching
    // them here would drag genuine API failures into the chunk bucket.
    expect(fingerprintOf('TypeError: Failed to fetch')).toBeUndefined();
    expect(fingerprintOf('TypeError: Load failed')).toBeUndefined();
  });

  it('reports the first occurrence and mutes the rest of the session', () => {
    const make = (): Parameters<typeof filterExceptionForPosthog>[0] => ({
      event: '$exception',
      properties: {
        $exception_list: [{ value: 'Failed to fetch dynamically imported module: https://x/a.js' }],
      },
    });
    const first = make();
    expect(filterExceptionForPosthog(first)).toBe(first);
    // A stale bundle is one condition for the whole tab: a stale session
    // averages dozens of captures repeating the same fact, and the retries
    // can be captured both natively and by a boundary.
    expect(filterExceptionForPosthog(make())).toBeNull();
    expect(
      filterExceptionForPosthog({
        event: '$exception',
        properties: {
          $exception_list: [{ value: 'TypeError: Importing a module script failed.' }],
        },
      })
    ).toBeNull();
  });
});

describe('filterExceptionForPosthog — troika worker-init dedupe', () => {
  const TROIKA_ERROR =
    'Worker module function was called but `init` did not return a callable function';

  it("pins a stable fingerprint so every deploy's chunk hash groups into one issue", () => {
    const e = {
      event: '$exception',
      properties: { $exception_list: [{ value: TROIKA_ERROR }] },
    };
    const result = filterExceptionForPosthog(e);
    expect(result).toBe(e);
    expect(result?.properties?.$exception_fingerprint).toBe('troika-worker-init-failed');
  });

  it('reports the first occurrence and mutes the rest of the session', () => {
    const make = (): Parameters<typeof filterExceptionForPosthog>[0] => ({
      event: '$exception',
      properties: { $exception_list: [{ value: TROIKA_ERROR }] },
    });
    expect(filterExceptionForPosthog(make())).not.toBeNull();
    // Every subsequent <Text> sync in the same broken session throws again.
    expect(filterExceptionForPosthog(make())).toBeNull();
    expect(filterExceptionForPosthog(make())).toBeNull();
  });

  it('does not fingerprint unrelated errors', () => {
    const e = {
      event: '$exception',
      properties: { $exception_list: [{ value: 'TypeError: foo is not a function' }] },
    };
    const result = filterExceptionForPosthog(e);
    expect(result).toBe(e);
    expect(result?.properties?.$exception_fingerprint).toBeUndefined();
  });
});

describe('filterExceptionForPosthog — troika SDF instancing dedupe', () => {
  const SDF_ERROR = 'ANGLE_instanced_arrays not supported';

  it("pins a stable fingerprint so every deploy's chunk hash groups into one issue", () => {
    const e = {
      event: '$exception',
      properties: { $exception_list: [{ value: SDF_ERROR }] },
    };
    const result = filterExceptionForPosthog(e);
    expect(result).toBe(e);
    expect(result?.properties?.$exception_fingerprint).toBe('troika-sdf-instancing-unsupported');
  });

  it('reports the first occurrence and mutes the rest of the session', () => {
    const make = (): Parameters<typeof filterExceptionForPosthog>[0] => ({
      event: '$exception',
      properties: { $exception_list: [{ value: SDF_ERROR }] },
    });
    expect(filterExceptionForPosthog(make())).not.toBeNull();
    expect(filterExceptionForPosthog(make())).toBeNull();
    expect(filterExceptionForPosthog(make())).toBeNull();
  });
});

describe('filterExceptionForPosthog — troika font-data fetch dedupe', () => {
  const fontFetchFailure = (filename: string): Parameters<typeof filterExceptionForPosthog>[0] => ({
    event: '$exception',
    properties: {
      $exception_list: [
        {
          type: 'Error',
          value: '',
          stacktrace: {
            frames: [
              { function: 'async Promise.all', filename: 'index 0', in_app: true },
              { filename, in_app: false },
            ],
          },
        },
      ],
    },
  });

  it.each([
    'https://gridfinitylayouttool.com/assets/three-render-2ML0HjQM.js',
    'https://gridfinitylayouttool.com/assets/three-render-CvZc_NcT.js',
    'http://localhost:5173/node_modules/.vite/deps/troika-three-text.js',
  ])('pins one fingerprint for the throw from %s', (filename) => {
    const result = filterExceptionForPosthog(fontFetchFailure(filename));
    expect(result?.properties?.$exception_fingerprint).toBe('troika-font-data-fetch-failed');
  });

  it('reports the first occurrence and mutes the rest of the session', () => {
    const chunk = 'https://gridfinitylayouttool.com/assets/three-render-2ML0HjQM.js';
    expect(filterExceptionForPosthog(fontFetchFailure(chunk))).not.toBeNull();
    expect(filterExceptionForPosthog(fontFetchFailure(chunk))).toBeNull();
    expect(filterExceptionForPosthog(fontFetchFailure(chunk))).toBeNull();
  });

  it('leaves an empty-message error from app code with its own grouping', () => {
    const e = fontFetchFailure('https://gridfinitylayouttool.com/assets/designer-Bx9a.js');
    const result = filterExceptionForPosthog(e);
    expect(result).toBe(e);
    expect(result?.properties?.$exception_fingerprint).toBeUndefined();
  });
});

describe('filterExceptionForPosthog — runtime below the support floor', () => {
  const make = (value: string): Parameters<typeof filterExceptionForPosthog>[0] => ({
    event: '$exception',
    properties: { $exception_list: [{ type: 'TypeError', value }] },
  });

  function withoutBuiltin(target: object, key: string, run: () => void): void {
    const descriptor = Object.getOwnPropertyDescriptor(target, key);
    Reflect.deleteProperty(target, key);
    try {
      run();
    } finally {
      if (descriptor) Object.defineProperty(target, key, descriptor);
    }
  }

  it('collapses every error from a browser missing Object.hasOwn into one issue per session', () => {
    withoutBuiltin(Object, 'hasOwn', () => {
      const first = filterExceptionForPosthog(make('Object.hasOwn is not a function'));
      expect(first?.properties?.$exception_fingerprint).toBe('unsupported-browser-runtime');
      expect(filterExceptionForPosthog(make('e.at is not a function'))).toBeNull();
    });
  });

  it('collapses errors from a browser missing Array.prototype.at the same way', () => {
    withoutBuiltin(Array.prototype, 'at', () => {
      const first = filterExceptionForPosthog(make('e.at is not a function'));
      expect(first?.properties?.$exception_fingerprint).toBe('unsupported-browser-runtime');
      expect(filterExceptionForPosthog(make('Object.hasOwn is not a function'))).toBeNull();
    });
  });

  it('leaves errors from a supported runtime on their own fingerprint', () => {
    const result = filterExceptionForPosthog(make('e.at is not a function'));
    expect(result?.properties?.$exception_fingerprint).toBeUndefined();
  });
});

describe('filterExceptionForPosthog — per-session capture cap', () => {
  const appError = (value: string): Parameters<typeof filterExceptionForPosthog>[0] => ({
    event: '$exception',
    properties: { $exception_list: [{ type: 'TypeError', value }] },
  });

  it('caps one looping identity without touching others', () => {
    for (let i = 0; i < 10; i++) {
      expect(filterExceptionForPosthog(appError('x is not a function'))).not.toBeNull();
    }
    expect(filterExceptionForPosthog(appError('x is not a function'))).toBeNull();
    expect(filterExceptionForPosthog(appError('x is not a function'))).toBeNull();

    // A different identity is unaffected by the exhausted one.
    expect(filterExceptionForPosthog(appError('y is undefined'))).not.toBeNull();
  });

  it('caps a pinned-fingerprint burst that no once-per-session gate covers', () => {
    const workerReset = (): Parameters<typeof filterExceptionForPosthog>[0] => ({
      event: '$exception',
      properties: { $exception_list: [{ value: 'Worker was reset' }] },
    });
    for (let i = 0; i < 10; i++) {
      expect(filterExceptionForPosthog(workerReset())).not.toBeNull();
    }
    expect(filterExceptionForPosthog(workerReset())).toBeNull();
  });

  it('resets with the seam', () => {
    for (let i = 0; i < 11; i++) filterExceptionForPosthog(appError('loop'));
    expect(filterExceptionForPosthog(appError('loop'))).toBeNull();
    resetSessionCaptureCounts();
    expect(filterExceptionForPosthog(appError('loop'))).not.toBeNull();
  });
});

describe('R3F canvas teardown race', () => {
  const CHROME = "Cannot read properties of null (reading 'addEventListener')";
  const canvasFrames = [
    { function: 'Ei' },
    { function: 'onCreated' },
    { function: 'Object.connect' },
  ];

  it('drops the null listener target thrown from the canvas connect path', () => {
    const e = {
      event: '$exception',
      properties: {
        $exception_list: [{ value: CHROME, stacktrace: { frames: canvasFrames } }],
      },
    };
    expect(filterExceptionForPosthog(e)).toBeNull();
  });

  it('keeps the same message when no connect frame is involved', () => {
    const e = {
      event: '$exception',
      properties: {
        $exception_list: [
          { value: CHROME, stacktrace: { frames: [{ function: 'useMeasureTool' }] } },
        ],
      },
    };
    expect(filterExceptionForPosthog(e)).toBe(e);
  });

  it('keeps an unrelated error that happens to run through a connect frame', () => {
    const e = {
      event: '$exception',
      properties: {
        $exception_list: [
          { value: 'TypeError: foo is not a function', stacktrace: { frames: canvasFrames } },
        ],
      },
    };
    expect(filterExceptionForPosthog(e)).toBe(e);
  });

  it('matches the WebKit phrasing of the same throw', () => {
    const e = {
      event: '$exception',
      properties: {
        $exception_list: [
          {
            value: "null is not an object (evaluating 'target.addEventListener')",
            stacktrace: { frames: canvasFrames },
          },
        ],
      },
    };
    expect(filterExceptionForPosthog(e)).toBeNull();
  });

  it('matches the Firefox phrasing of the same throw', () => {
    const e = {
      event: '$exception',
      properties: {
        $exception_list: [
          {
            value: 'can\'t access property "addEventListener", t is null',
            stacktrace: { frames: canvasFrames },
          },
        ],
      },
    };
    expect(filterExceptionForPosthog(e)).toBeNull();
  });

  it('keeps the error when frames are absent entirely', () => {
    const e = {
      event: '$exception',
      properties: { $exception_list: [{ value: CHROME }] },
    };
    expect(filterExceptionForPosthog(e)).toBe(e);
  });
});

describe('WebKit navigation aborts', () => {
  it.each([
    ['no stacktrace at all', { value: 'AbortError: AbortError' }],
    ['empty frames', { value: 'AbortError: AbortError', stacktrace: { frames: [] } }],
    [
      'wordier WebKit phrasing',
      { value: 'AbortError: The operation was aborted.', stacktrace: { frames: [] } },
    ],
  ])('drops a stackless AbortError with %s', (_shape, exception) => {
    const e = { event: '$exception', properties: { $exception_list: [exception] } };
    expect(filterExceptionForPosthog(e)).toBeNull();
  });

  it('keeps an AbortError that carries app frames', () => {
    const e = {
      event: '$exception',
      properties: {
        $exception_list: [
          {
            value: 'AbortError: AbortError',
            stacktrace: { frames: [{ function: 'loadSharedLayout' }] },
          },
        ],
      },
    };
    expect(filterExceptionForPosthog(e)).toBe(e);
  });

  it('keeps other stackless DOMExceptions', () => {
    const e = {
      event: '$exception',
      properties: {
        $exception_list: [{ value: 'UnknownError: Database deleted by request of the user' }],
      },
    };
    expect(filterExceptionForPosthog(e)).toBe(e);
  });
});

describe('abandoned aborts', () => {
  const abortWith = (value: string) => ({
    event: '$exception',
    properties: {
      $exception_list: [
        {
          type: 'DOMException',
          value,
          stacktrace: { frames: [{ function: '<anonymous>', filename: 'useScanSession.ts' }] },
        },
      ],
    },
  });

  it('drops the rejection of an abort made with abandon', () => {
    const controller = new AbortController();
    abandon(controller);
    const reason = controller.signal.reason as DOMException;
    // posthog-js records a DOMException's value as `name: message`.
    expect(filterExceptionForPosthog(abortWith(`${reason.name}: ${reason.message}`))).toBeNull();
  });

  it('keeps an abort with no reason, which a timeout can also make', () => {
    const e = abortWith('AbortError: signal is aborted without reason');
    expect(filterExceptionForPosthog(e)).toBe(e);
  });
});

describe('a browser without IndexedDB', () => {
  const exceptionWith = (value: string) => ({
    event: '$exception',
    properties: { $exception_list: [{ type: 'Error', value }] },
  });

  it('drops the error of a missing database, and keeps one of a database that fails', () => {
    expect(filterExceptionForPosthog(exceptionWith(new MissingDatabaseError().message))).toBeNull();
    const failed = exceptionWith('Internal error opening backing store for indexedDB.open.');
    expect(filterExceptionForPosthog(failed)).toBe(failed);
  });
});

describe('scripts that Chrome on iOS injects', () => {
  const PAGE = 'https://gridfinitylayouttool.com/';
  const CHROME_IOS =
    'Mozilla/5.0 (iPhone; CPU iPhone OS 26_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/151.0.7922.44 Mobile/15E148 Safari/604.1';
  const SAFARI_IOS =
    'Mozilla/5.0 (iPhone; CPU iPhone OS 26_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.2 Mobile/15E148 Safari/604.1';

  const overflow = (...filenames: Array<string | undefined>) => ({
    event: '$exception',
    properties: {
      $exception_list: [
        {
          type: 'RangeError',
          value: 'Maximum call stack size exceeded.',
          stacktrace: {
            frames: filenames.map((filename) => ({ function: 'Ck', filename, in_app: true })),
          },
        },
      ],
    },
  });

  const browse = (userAgent: string): void => {
    vi.stubGlobal('navigator', { userAgent });
    vi.stubGlobal('location', new URL(`${PAGE}designer`));
  };

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it.each([
    ['the page', PAGE],
    ['a page with a query and a hash', `${PAGE}l/abc?from=x.js#y`],
  ])('drops a throw whose frames all name %s', (_name, filename) => {
    browse(CHROME_IOS);
    expect(filterExceptionForPosthog(overflow(filename, filename))).toBeNull();
  });

  it.each([
    ['one frame of a script file', [PAGE, `${PAGE}assets/index-abc123.js`]],
    ['one frame of a script file with a query', [PAGE, `${PAGE}sw.js?dpl=1`]],
    ['one frame with no file', [PAGE, undefined]],
    ['a frame of another site', ['https://example.com/']],
    ['no frames', []],
  ])('keeps a throw with %s', (_name, filenames) => {
    browse(CHROME_IOS);
    const e = overflow(...filenames);
    expect(filterExceptionForPosthog(e)).toBe(e);
  });

  it('keeps the same throw in Safari, where a fault of an inline script still reports', () => {
    browse(SAFARI_IOS);
    const e = overflow(PAGE, PAGE);
    expect(filterExceptionForPosthog(e)).toBe(e);
  });
});

describe('injected-script throws', () => {
  const NULL_CLICK = "TypeError: Cannot read properties of null (reading 'click')";
  const withFrames = (frames: Array<Record<string, unknown>>) => ({
    event: '$exception',
    properties: { $exception_list: [{ value: NULL_CLICK, stacktrace: { frames } }] },
  });

  it.each([
    ['an <anonymous> filename', { filename: '<anonymous>' }],
    ['an empty filename', { filename: '' }],
    ['no filename', {}],
  ])('drops a lone non-app frame with %s', (_shape, frame) => {
    const e = withFrames([{ function: 'window.x7Kq2', in_app: false, ...frame }]);
    expect(filterExceptionForPosthog(e)).toBeNull();
  });

  it('keeps a lone <anonymous> frame that posthog-js marks in_app', () => {
    const e = withFrames([{ function: 'onClick', filename: '<anonymous>', in_app: true }]);
    expect(filterExceptionForPosthog(e)).toBe(e);
  });

  it('keeps a lone <anonymous> frame with no in_app flag', () => {
    const e = withFrames([{ function: 'onClick', filename: '<anonymous>' }]);
    expect(filterExceptionForPosthog(e)).toBe(e);
  });

  it('keeps a lone non-app frame that names a file', () => {
    const e = withFrames([
      { function: 'x', filename: 'https://cdn.example.com/widget.js', in_app: false },
    ]);
    expect(filterExceptionForPosthog(e)).toBe(e);
  });

  it('drops a multi-frame stack where every frame is non-app and fileless', () => {
    const e = {
      event: '$exception',
      properties: {
        $exception_list: [
          {
            type: 'RangeError',
            value: 'RangeError: Maximum call stack size exceeded',
            stacktrace: {
              frames: [
                {
                  function: 'Object.getOwnPropertyDescriptor',
                  filename: '<anonymous>',
                  in_app: false,
                },
                {
                  function: 'Object._getOwnPropertyDescriptor',
                  filename: '<anonymous>',
                  in_app: false,
                },
                { function: 'Object.getOwnPropertyDescriptor', filename: '', in_app: false },
                { function: 'x', in_app: false },
              ],
            },
          },
        ],
      },
    };
    expect(filterExceptionForPosthog(e)).toBeNull();
  });

  it('keeps a multi-frame fileless stack when one frame lacks the in_app flag', () => {
    const e = withFrames([
      { function: 'a', filename: '<anonymous>', in_app: false },
      { function: 'b', filename: '<anonymous>' },
    ]);
    expect(filterExceptionForPosthog(e)).toBe(e);
  });

  it('keeps an <anonymous> frame that app frames surround', () => {
    const e = withFrames([
      { function: 'handler', filename: '<anonymous>', in_app: false },
      {
        function: 'dismissBadge',
        filename: 'https://gridfinitylayouttool.com/assets/main.js',
        in_app: true,
      },
    ]);
    expect(filterExceptionForPosthog(e)).toBe(e);
  });
});

describe('posthog-js transport timeouts', () => {
  // posthog-js aborts with name `AbortError` and this message, and the event
  // carries them apart: `type` holds the name, `value` the bare message.
  it('drops the abort posthog-js raises when its own request times out', () => {
    const e = {
      event: '$exception',
      properties: {
        $exception_list: [
          {
            type: 'AbortError',
            value: 'PostHog request timed out after 3000ms',
            stacktrace: {
              frames: [{ function: 'fetchWithRetry', filename: '/assets/posthog.js' }],
            },
          },
        ],
      },
    };
    expect(filterExceptionForPosthog(e)).toBeNull();
  });

  it('drops it from the $exception_values fallback shape as well', () => {
    const e = {
      event: '$exception',
      properties: { $exception_values: ['PostHog request timed out after 3000ms'] },
    };
    expect(filterExceptionForPosthog(e)).toBeNull();
  });

  it('keeps an app request that timed out', () => {
    const e = {
      event: '$exception',
      properties: {
        $exception_list: [
          {
            type: 'AbortError',
            value: 'Request timed out after 3000ms',
            stacktrace: { frames: [{ function: 'loadSharedLayout' }] },
          },
        ],
      },
    };
    expect(filterExceptionForPosthog(e)).toBe(e);
  });
});

describe('extension-sourced exceptions', () => {
  it('drops a throw whose frames come from an extension script', () => {
    const e = {
      event: '$exception',
      properties: {
        $exception_list: [
          {
            value: 'TypeError: chrome.runtime is undefined',
            stacktrace: {
              frames: [
                { function: 'x', filename: 'https://gridfinitylayouttool.com/assets/main.js' },
                { function: 'y', filename: 'chrome-extension://abcdef/content.js' },
              ],
            },
          },
        ],
      },
    };
    expect(filterExceptionForPosthog(e)).toBeNull();
  });

  it('drops a Safari app-bundle extension throw whose frames use a file:// path', () => {
    // Every frame of the observed UnavailableError points at the PayPal Honey
    // Safari extension, injected from the app bundle instead of an extension
    // scheme. The bare value cannot be message-matched, so the frame carries it.
    const honeyFile =
      'file:///Applications/PayPal Honey.app/Contents/PlugIns/Extension.appex/Contents/Resources/Honey.safariextension/h0.js';
    const e = {
      event: '$exception',
      properties: {
        $exception_list: [
          {
            value: 'UnavailableError',
            stacktrace: {
              frames: [
                { function: 'a', filename: honeyFile },
                { function: 'b', filename: honeyFile },
              ],
            },
          },
        ],
      },
    };
    expect(filterExceptionForPosthog(e)).toBeNull();
  });

  it('drops a Safari extension throw whose frames Safari masks', () => {
    const e = {
      event: '$exception',
      properties: {
        $exception_list: [
          {
            type: 'TypeError',
            value: 'Cannot call a class as a function',
            stacktrace: {
              frames: [
                { function: 'a', filename: 'webkit-masked-url://hidden/', in_app: false },
                { function: 'b', filename: 'webkit-masked-url://hidden/', in_app: false },
              ],
            },
          },
        ],
      },
    };
    expect(filterExceptionForPosthog(e)).toBeNull();
  });

  it('keeps a throw whose frames are all first-party', () => {
    const e = {
      event: '$exception',
      properties: {
        $exception_list: [
          {
            value: 'TypeError: cannot read x',
            stacktrace: {
              frames: [
                { function: 'x', filename: 'https://gridfinitylayouttool.com/assets/main.js' },
              ],
            },
          },
        ],
      },
    };
    expect(filterExceptionForPosthog(e)).toBe(e);
  });

  it('keeps a throw with no frame filenames', () => {
    const e = {
      event: '$exception',
      properties: {
        $exception_list: [{ value: 'TypeError: cannot read x', stacktrace: { frames: [{}] } }],
      },
    };
    expect(filterExceptionForPosthog(e)).toBe(e);
  });
});
