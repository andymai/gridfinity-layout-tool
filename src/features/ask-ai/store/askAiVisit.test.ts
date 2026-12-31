import { beforeEach, describe, expect, it, vi } from 'vitest';
import { askAiVisit, endVisit, startVisit } from '@/features/ask-ai/store/askAiVisit';
import { trackEvent } from '@/shared/analytics/posthog/trackEvent';
import { resetAllStores } from '@/test/testUtils';

vi.mock('@/shared/analytics/posthog/trackEvent', () => ({
  trackEvent: vi.fn(),
  getDeviceType: () => 'desktop',
}));

beforeEach(() => {
  resetAllStores();
  Object.assign(askAiVisit, { opened: null, asked: false, shown: 'loading' });
  vi.mocked(trackEvent).mockClear();
});

describe('askAiVisit', () => {
  it('keeps what the panel showed before the visit starts, because its effects run first', () => {
    askAiVisit.shown = 'resting';
    startVisit('button', 'layout');
    endVisit('closed');
    endVisit('left');
    expect(trackEvent).toHaveBeenCalledExactlyOnceWith('ask_ai_closed_unasked', {
      way: 'button',
      tool: 'layout',
      seconds: 0,
      end: 'closed',
      state: 'resting',
    });
  });

  it('sends nothing after a question that went before the visit started', () => {
    askAiVisit.asked = true;
    startVisit('part', 'designer');
    endVisit('closed');
    expect(trackEvent).not.toHaveBeenCalled();
  });
});
