// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { trackAskAiOpened } from './events';
import { trackEvent } from './trackEvent';

vi.mock('./trackEvent', () => ({ trackEvent: vi.fn(), getDeviceType: () => 'desktop' }));

beforeEach(() => {
  sessionStorage.clear();
  vi.mocked(trackEvent).mockClear();
});
afterEach(() => {
  vi.restoreAllMocks();
});

describe('trackAskAiOpened', () => {
  it('sends one event for a tab session, with the first way in and its tool', () => {
    trackAskAiOpened('palette', 'designer');
    trackAskAiOpened('button', 'layout');
    expect(trackEvent).toHaveBeenCalledOnce();
    expect(trackEvent).toHaveBeenCalledWith('ask_ai_opened', { way: 'palette', tool: 'designer' });
  });

  it('sends nothing when the session store is blocked, because nothing can hold the limit of one', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('blocked');
    });
    trackAskAiOpened('button', 'layout');
    trackAskAiOpened('button', 'layout');
    expect(trackEvent).not.toHaveBeenCalled();
  });
});
