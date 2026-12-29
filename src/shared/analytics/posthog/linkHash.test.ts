// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { linkContentInAddressBar, stripUrlFragments, whenLinkContentCleared } from './linkHash';

afterEach(() => {
  window.history.replaceState(null, '', '/');
  vi.useRealTimers();
});

describe('link content in analytics', () => {
  it('knows a share, plan or changes link from any other hash', () => {
    window.history.replaceState(null, '', '/#plan=v1.abc');
    expect(linkContentInAddressBar()).toBe(true);
    window.history.replaceState(null, '', '/#changes=v1.abc');
    expect(linkContentInAddressBar()).toBe(true);
    window.history.replaceState(null, '', '/#layout=v1.abc');
    expect(linkContentInAddressBar()).toBe(true);
    window.history.replaceState(null, '', '/#share=eyJ');
    expect(linkContentInAddressBar()).toBe(true);
    window.history.replaceState(null, '', '/designer?from=phone#design=v1.abc');
    expect(linkContentInAddressBar()).toBe(true);
    window.history.replaceState(null, '', '/#layers');
    expect(linkContentInAddressBar()).toBe(false);
  });

  it('drops the hash from every URL property, the person properties included', () => {
    const event = stripUrlFragments({
      event: '$pageview',
      properties: {
        $current_url: 'https://gridfinitylayouttool.com/#share=eyJsYWJlbCI6Ik0zIn0',
        $session_entry_url: 'https://gridfinitylayouttool.com/?utm_source=x#plan=v1.abc',
        $pathname: '/',
        note: 'a#b',
      },
      $set_once: { $initial_current_url: 'https://gridfinitylayouttool.com/#plan=v1.abc' },
    });
    expect(event.properties).toEqual({
      $current_url: 'https://gridfinitylayouttool.com/',
      $session_entry_url: 'https://gridfinitylayouttool.com/?utm_source=x',
      $pathname: '/',
      note: 'a#b',
    });
    expect(event.$set_once).toEqual({ $initial_current_url: 'https://gridfinitylayouttool.com/' });
    const nested = stripUrlFragments({
      event: '$identify',
      properties: { $set_once: { $initial_current_url: 'https://x.com/#plan=v1.abc' } },
    });
    expect(nested.properties?.$set_once).toEqual({ $initial_current_url: 'https://x.com/' });
  });

  it('waits until the link content leaves the address bar', async () => {
    vi.useFakeTimers();
    window.history.replaceState(null, '', '/#plan=v1.abc');
    let done = false;
    void whenLinkContentCleared(100).then(() => (done = true));
    await vi.advanceTimersByTimeAsync(300);
    expect(done).toBe(false);
    window.history.replaceState(null, '', '/');
    await vi.advanceTimersByTimeAsync(100);
    expect(done).toBe(true);
  });
});
