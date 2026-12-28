// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { AnalyticsData } from './identity';

const analytics = vi.hoisted(() => ({ active: true, started: true }));
const setPersonPropertiesForFlags = vi.hoisted(() => vi.fn());

vi.mock('./init', () => ({
  getPosthogInstance: () => (analytics.started ? { setPersonPropertiesForFlags } : null),
  isAnalyticsActive: () => analytics.active,
}));

vi.mock('./trackEvent', () => ({
  getDeviceType: () => 'desktop',
}));

// Stateful stand-in for the persisted analytics record: the dedupe guard
// lives in this record, so the mock must behave like storage (writes are
// visible to later loads), not return a fresh object per call.
let record: AnalyticsData;

vi.mock('./identity', () => ({
  loadAnalyticsData: () => record,
  saveAnalyticsData: (data: AnalyticsData) => {
    record = data;
  },
  getFirstSeenDate: () => '2026-01-01T00:00:00.000Z',
  waitingProperties: { set: null, once: null },
}));

import {
  attachPersonProperties,
  computeEngagementTier,
  queueOnceProperties,
  updatePersonProperties,
} from './eventsPerson';

interface Outgoing {
  event: string;
  properties: Record<string, unknown>;
  $set?: Record<string, unknown>;
  $set_once?: Record<string, unknown>;
}

function send(
  event = 'bin_created',
  fields: Partial<Outgoing> = {},
  attach = attachPersonProperties
): Outgoing {
  const outgoing: Outgoing = {
    event,
    properties: { $process_person_profile: true },
    ...fields,
  };
  attach(outgoing);
  return outgoing;
}

beforeEach(() => {
  // Takes what an earlier test left waiting.
  send();
  analytics.active = true;
  analytics.started = true;
  setPersonPropertiesForFlags.mockClear();
  record = {
    userId: 'u1',
    firstSeen: '2026-01-01T00:00:00.000Z',
    featureFlags: {},
    milestones: {},
    designsCreated: 0,
    lastSetPayload: '',
    onceTraitsSent: false,
    pwaInstallAvailableDay: '',
    cspViolationsDay: '',
    cspViolations: [],
    landingVariant: '',
    turnedOnByUser: false,
  };
});

describe('person properties on outgoing events', () => {
  it('go out with the next event, and only that one', () => {
    updatePersonProperties();

    const first = send();
    expect(first.$set).toMatchObject({ designs_created: 0, primary_device: 'desktop' });
    expect(first.$set_once).toMatchObject({
      first_seen: '2026-01-01T00:00:00.000Z',
      initial_device: 'desktop',
    });
    expect(send()).not.toHaveProperty('$set');
    expect(send()).not.toHaveProperty('$set_once');
  });

  it('stay home while nothing changed', () => {
    updatePersonProperties();
    send();
    updatePersonProperties();

    const next = send();
    expect(next).not.toHaveProperty('$set');
    expect(next).not.toHaveProperty('$set_once');
  });

  it('go out as the latest values when several changes came before an event', () => {
    updatePersonProperties();
    send();
    record.designsCreated = 1;
    updatePersonProperties();
    record.designsCreated = 2;
    updatePersonProperties();

    expect(send().$set).toMatchObject({ designs_created: 2 });
  });

  it('do not go out when a value is back where it was', () => {
    updatePersonProperties();
    send();
    record.designsCreated = 1;
    updatePersonProperties();
    record.designsCreated = 0;
    updatePersonProperties();

    expect(send()).not.toHaveProperty('$set');
  });

  it('wait for an event that PostHog reads them from', () => {
    updatePersonProperties();

    expect(send('$exception')).not.toHaveProperty('$set');
    expect(send('$snapshot')).not.toHaveProperty('$set');
    expect(
      send('$pageview', { properties: { $process_person_profile: false } })
    ).not.toHaveProperty('$set');
    expect(send('$identify')).toHaveProperty('$set');
  });

  it('do not wait while analytics is off', () => {
    analytics.active = false;
    updatePersonProperties();

    expect(send()).not.toHaveProperty('$set');
  });

  it('reach the flag requests of this browser when they change', () => {
    updatePersonProperties();
    expect(setPersonPropertiesForFlags).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ designs_created: 0 }),
      false
    );

    send();
    setPersonPropertiesForFlags.mockClear();
    updatePersonProperties();
    expect(setPersonPropertiesForFlags).not.toHaveBeenCalled();
  });

  it('leave the newer values that another tab sent', () => {
    updatePersonProperties();
    send();
    record.designsCreated = 1;
    updatePersonProperties();
    const other = JSON.parse(record.lastSetPayload) as Record<string, unknown>;
    record = {
      ...record,
      designsCreated: 4,
      lastSetPayload: JSON.stringify({ ...other, designs_created: 4, engagement_tier: 'active' }),
    };

    expect(send('$pageleave')).not.toHaveProperty('$set');
  });

  it('reach the flag requests when they changed before PostHog started', () => {
    analytics.started = false;
    updatePersonProperties();
    analytics.started = true;
    updatePersonProperties();

    expect(setPersonPropertiesForFlags).toHaveBeenLastCalledWith(
      expect.objectContaining({ designs_created: 0 }),
      false
    );
  });

  it('go back in the flag requests when a value goes back', () => {
    updatePersonProperties();
    send();
    record.designsCreated = 1;
    updatePersonProperties();
    record.designsCreated = 0;
    updatePersonProperties();

    expect(setPersonPropertiesForFlags).toHaveBeenLastCalledWith(
      expect.objectContaining({ designs_created: 0 }),
      false
    );
  });

  it('keep the values that the event already carries', () => {
    updatePersonProperties();
    queueOnceProperties({ utm_source: 'reddit' });

    const sent = send('$identify', {
      $set: { email: 'a@example.com' },
      $set_once: { $initial_referrer: 'https://example.com' },
    });

    expect(sent.$set).toMatchObject({ email: 'a@example.com', designs_created: 0 });
    expect(sent.$set_once).toMatchObject({
      $initial_referrer: 'https://example.com',
      utm_source: 'reddit',
      first_seen: '2026-01-01T00:00:00.000Z',
    });
  });

  it('omit last_active, so an unchanged profile stays byte-identical', () => {
    updatePersonProperties();

    expect(send().$set).not.toHaveProperty('last_active');
  });

  it('go out after a library change', async () => {
    const { useLibraryStore } = await import('@/core/store/library');
    updatePersonProperties();
    send();

    useLibraryStore.setState((state) => ({
      library: {
        ...state.library,
        entries: [...state.library.entries, { id: 'l1', name: 'one', updatedAt: 0, binCount: 1 }],
      },
    }));
    updatePersonProperties();

    expect(send().$set).toHaveProperty('layout_count');
  });

  // Last in the group: vi.resetModules() re-creates the store modules, so any
  // test running after it would read different store instances than the
  // statically imported functions above.
  it('go out after a reload only when no event took them before it', async () => {
    const reload = async () => {
      vi.resetModules();
      const page = await import('./eventsPerson');
      page.updatePersonProperties();
      return () => send('$pageview', {}, page.attachPersonProperties);
    };

    await reload();
    const secondLoad = await reload();
    const pageview = secondLoad();
    expect(pageview).toHaveProperty('$set');
    expect(pageview).toHaveProperty('$set_once');

    const thirdLoad = await reload();
    expect(thirdLoad()).not.toHaveProperty('$set');
    expect(thirdLoad()).not.toHaveProperty('$set_once');
  });
});

describe('computeEngagementTier', () => {
  it('classifies by whichever of layout count or bin count is reached first', () => {
    expect(computeEngagementTier(0, 0)).toBe('new');
    expect(computeEngagementTier(2, 0)).toBe('active');
    expect(computeEngagementTier(5, 0)).toBe('power');
    // Second argument is distinct designs created, matching the designer
    // milestone rungs: one design is `first_design`, eight is `designs_8`.
    expect(computeEngagementTier(0, 1)).toBe('active');
    expect(computeEngagementTier(0, 7)).toBe('active');
    expect(computeEngagementTier(0, 8)).toBe('power');
    // A single layout and no designs is not engagement, however many bins are
    // in it — the bin count that used to reach 'active' here was synthesised.
    expect(computeEngagementTier(1, 0)).toBe('new');
  });
});
