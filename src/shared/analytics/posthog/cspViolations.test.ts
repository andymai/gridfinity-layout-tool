// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { listenForCspViolations } from './cspViolations';
import { pruneAnalyticsData } from './identity';

const state = vi.hoisted(() => ({
  analyticsActive: true,
  deliver: null as ((reports: { body: object }[]) => void) | null,
  options: null as object | null,
}));
const trackEvent = vi.hoisted(() => vi.fn());

vi.mock('./trackEvent', () => ({ trackEvent }));
vi.mock('./init', () => ({ isAnalyticsActive: () => state.analyticsActive }));

function violate(effectiveDirective: string, blockedURI: string, sourceFile = ''): void {
  document.dispatchEvent(
    Object.assign(new Event('securitypolicyviolation'), {
      effectiveDirective,
      blockedURI,
      sourceFile,
    })
  );
}

beforeAll(() => {
  vi.stubGlobal(
    'ReportingObserver',
    class {
      constructor(callback: NonNullable<typeof state.deliver>, options: object) {
        state.deliver = callback;
        state.options = options;
      }
      observe(): void {}
    }
  );
  listenForCspViolations();
});

beforeEach(() => {
  trackEvent.mockClear();
  pruneAnalyticsData();
  state.analyticsActive = true;
});

afterEach(() => {
  vi.useRealTimers();
});

describe('listenForCspViolations', () => {
  it('sends the directive, the origin and the path of the script', () => {
    violate(
      'connect-src',
      'https://example.com/a?token=secret',
      `${window.location.origin}/assets/index-abc.js?x=1`
    );

    expect(trackEvent).toHaveBeenCalledExactlyOnceWith('csp_violation', {
      directive: 'connect-src',
      blocked: 'https://example.com',
      source: '/assets/index-abc.js',
    });
  });

  it.each([
    ['inline', 'inline'],
    ['data', 'data'],
    ['blob:https://example.com/1234', 'blob'],
    ['wss://live.example.com/room/7', 'wss://live.example.com'],
  ])('sends %s as %s', (blockedURI, blocked) => {
    violate('default-src', blockedURI);

    expect(trackEvent).toHaveBeenCalledExactlyOnceWith(
      'csp_violation',
      expect.objectContaining({ blocked })
    );
  });

  it('asks for the reports from before it started', () => {
    expect(state.options).toEqual({ types: ['csp-violation'], buffered: true });

    state.deliver?.([
      { body: { effectiveDirective: 'script-src-elem', blockedURL: 'inline', sourceFile: null } },
    ]);

    expect(trackEvent).toHaveBeenCalledExactlyOnceWith('csp_violation', {
      directive: 'script-src-elem',
      blocked: 'inline',
      source: '',
    });
  });

  it('sends a violation once when the event and the observer both see it', () => {
    violate('img-src', 'https://example.com/a.png');
    state.deliver?.([
      {
        body: {
          effectiveDirective: 'img-src',
          blockedURL: 'https://example.com/b.png',
          sourceFile: null,
        },
      },
    ]);

    expect(trackEvent).toHaveBeenCalledOnce();
  });

  it('sends the same violation again on the next day', () => {
    vi.useFakeTimers({ now: new Date('2026-12-26T12:00:00Z') });
    violate('img-src', 'https://example.com/a.png');
    vi.setSystemTime(new Date('2026-12-27T12:00:00Z'));
    violate('img-src', 'https://example.com/a.png');

    expect(trackEvent).toHaveBeenCalledTimes(2);
  });

  it('stops after ten different violations in a day', () => {
    for (let i = 0; i < 12; i++) violate('connect-src', `https://host-${i}.example.com/`);

    expect(trackEvent).toHaveBeenCalledTimes(10);
  });

  it('sends a violation once a day across two builds of the same file', () => {
    violate('connect-src', 'data:x', `${window.location.origin}/assets/main-AbC_12-x.js`);
    violate('connect-src', 'data:x', `${window.location.origin}/assets/main-ZyX_98-w.js`);

    expect(trackEvent).toHaveBeenCalledOnce();
  });

  it('ignores the probe that zod makes, and no other eval', () => {
    violate('script-src', 'eval', `${window.location.origin}/assets/startup-vendor-AbC_12-x.js`);
    expect(trackEvent).not.toHaveBeenCalled();

    violate('script-src', 'eval', `${window.location.origin}/assets/main-AbC_12-x.js`);
    expect(trackEvent).toHaveBeenCalledOnce();
  });

  it.each([
    ['chrome-extension', ''],
    ['inline', 'moz-extension://1234/content.js'],
  ])('ignores browser extensions (%s, %s)', (blockedURI, sourceFile) => {
    violate('script-src-elem', blockedURI, sourceFile);

    expect(trackEvent).not.toHaveBeenCalled();
  });

  it('sends nothing while analytics is off', () => {
    state.analyticsActive = false;
    violate('img-src', 'https://example.com/a.png');

    expect(trackEvent).not.toHaveBeenCalled();
  });
});
