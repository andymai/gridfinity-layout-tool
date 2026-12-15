import { beforeEach, describe, expect, it, vi } from 'vitest';

const trackEventMock = vi.fn();

vi.mock('./trackEvent', () => ({
  trackEvent: (name: string, properties?: Record<string, unknown>) => {
    trackEventMock(name, properties);
  },
}));

import { trackDesignHandoff } from './handoffEvents';

describe('trackDesignHandoff', () => {
  beforeEach(() => trackEventMock.mockReset());

  it('sends the action', () => {
    trackDesignHandoff('opened_designer');
    expect(trackEventMock).toHaveBeenCalledWith('design_handoff', { action: 'opened_designer' });
  });

  it('sends the count of a placement', () => {
    trackDesignHandoff('tray_placed', 3);
    expect(trackEventMock).toHaveBeenCalledWith('design_handoff', {
      action: 'tray_placed',
      count: 3,
    });
  });
});
