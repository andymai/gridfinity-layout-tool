// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest';
import { trackSizeEdit } from './editorEvents';
import { trackEvent } from './trackEvent';

vi.mock('./trackEvent', () => ({ trackEvent: vi.fn() }));

afterEach(() => vi.restoreAllMocks());

it('sends waiting edits before PostHog empties its queue on a hidden page', () => {
  const order: string[] = [];
  vi.mocked(trackEvent).mockImplementation((name) => void order.push(name));
  // PostHog listens from its start, so before the first edit.
  document.addEventListener('visibilitychange', () => order.push('queue emptied'));

  trackSizeEdit('designer', 'width', 'by_button');
  vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden');
  document.dispatchEvent(new Event('visibilitychange', { bubbles: true }));

  expect(order).toEqual(['size_edited', 'queue emptied']);
});
