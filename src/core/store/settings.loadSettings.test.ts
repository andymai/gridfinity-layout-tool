// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from 'vitest';
import { loadSettings, loadStoredSettings } from './settings.normalize';
import { DEFAULT_SETTINGS } from './settings.types';

// Mock localStorage backend to control what loadSettings reads
vi.mock('@/core/storage/backends/localStorage', () => ({
  loadFromLocalStorage: vi.fn(),
  saveToLocalStorage: vi.fn(),
}));

// Mock the tracking opt-out check
vi.mock('@/shared/analytics/posthog/privacy', () => ({
  isTrackingOptOut: vi.fn(() => false),
}));

import { loadFromLocalStorage } from '@/core/storage/backends/localStorage';
import { isTrackingOptOut } from '@/shared/analytics/posthog/privacy';

describe('loadSettings - browser privacy signals', () => {
  afterEach(() => {
    vi.mocked(isTrackingOptOut).mockReturnValue(false);
  });

  it('defaults analyticsEnabled to true when no privacy signal', () => {
    vi.mocked(loadFromLocalStorage).mockReturnValue({ ok: true, value: null });
    vi.mocked(isTrackingOptOut).mockReturnValue(false);
    const settings = loadSettings();
    expect(settings.analyticsEnabled).toBe(true);
  });

  it('defaults analyticsEnabled to false when privacy signal detected (new user)', () => {
    vi.mocked(loadFromLocalStorage).mockReturnValue({ ok: true, value: null });
    vi.mocked(isTrackingOptOut).mockReturnValue(true);
    const settings = loadSettings();
    expect(settings.analyticsEnabled).toBe(false);
  });

  it('respects explicit user choice even when privacy signal is active', () => {
    vi.mocked(loadFromLocalStorage).mockReturnValue({
      ok: true,
      value: { analyticsEnabled: true },
    });
    vi.mocked(isTrackingOptOut).mockReturnValue(true);
    const settings = loadSettings();
    expect(settings.analyticsEnabled).toBe(true);
  });

  it('respects explicit opt-out even when no privacy signal', () => {
    vi.mocked(loadFromLocalStorage).mockReturnValue({
      ok: true,
      value: { analyticsEnabled: false },
    });
    vi.mocked(isTrackingOptOut).mockReturnValue(false);
    const settings = loadSettings();
    expect(settings.analyticsEnabled).toBe(false);
  });
});

describe('loadSettings - export destination', () => {
  it('keeps stored export destination fields and repairs bad ones', () => {
    vi.mocked(loadFromLocalStorage).mockReturnValue({
      ok: true,
      value: { exportUrlEnabled: true, exportUrl: 'https://nas.local/upload', exportFolderName: 7 },
    });
    const settings = loadSettings();
    expect(settings.exportUrlEnabled).toBe(true);
    expect(settings.exportUrl).toBe('https://nas.local/upload');
    expect(settings.exportUrlHeaderValue).toBe('');
    expect(settings.exportFolderName).toBeNull();
  });
});

describe('loadSettings - preview background', () => {
  it.each([
    ['#3d5a80', '#3d5a80'],
    ['theme', 'theme'],
    ['#FFF', 'theme'],
    ['purple', 'theme'],
    [42, 'theme'],
  ])('reads a stored %s as %s', (stored, expected) => {
    vi.mocked(loadFromLocalStorage).mockReturnValue({
      ok: true,
      value: { previewBackground: stored },
    });
    expect(loadSettings().previewBackground).toBe(expected);
  });
});

describe('loadSettings - measure unit', () => {
  it('keeps a stored centimeter unit', () => {
    vi.mocked(loadFromLocalStorage).mockReturnValue({ ok: true, value: { measureUnit: 'cm' } });
    expect(loadSettings().measureUnit).toBe('cm');
  });

  it('falls back to millimeters for a missing or unknown unit', () => {
    vi.mocked(loadFromLocalStorage).mockReturnValue({ ok: true, value: {} });
    expect(loadSettings().measureUnit).toBe('mm');
    vi.mocked(loadFromLocalStorage).mockReturnValue({ ok: true, value: { measureUnit: 'ft' } });
    expect(loadSettings().measureUnit).toBe('mm');
  });
});

describe('loadSettings - label sheets', () => {
  it('keeps one design per sheet once chosen', () => {
    vi.mocked(loadFromLocalStorage).mockReturnValue({
      ok: true,
      value: { labelSheets: 'perDesign' },
    });
    expect(loadSettings().labelSheets).toBe('perDesign');
  });

  it('falls back to shared sheets for a missing or unknown value', () => {
    vi.mocked(loadFromLocalStorage).mockReturnValue({ ok: true, value: {} });
    expect(loadSettings().labelSheets).toBe('mixed');
    vi.mocked(loadFromLocalStorage).mockReturnValue({ ok: true, value: { labelSheets: 'single' } });
    expect(loadSettings().labelSheets).toBe('mixed');
  });
});

describe('loadSettings - lip color across split faces', () => {
  it('restores the option once turned on', () => {
    vi.mocked(loadFromLocalStorage).mockReturnValue({
      ok: true,
      value: { extendLipColorAcrossSplits: true },
    });
    expect(loadSettings().extendLipColorAcrossSplits).toBe(true);
  });

  it('is off for a missing or malformed value', () => {
    vi.mocked(loadFromLocalStorage).mockReturnValue({ ok: true, value: {} });
    expect(loadSettings().extendLipColorAcrossSplits).toBe(false);
    vi.mocked(loadFromLocalStorage).mockReturnValue({
      ok: true,
      value: { extendLipColorAcrossSplits: 'yes' },
    });
    expect(loadSettings().extendLipColorAcrossSplits).toBe(false);
  });
});

describe('loadSettings - start in', () => {
  it('keeps a stored tool', () => {
    vi.mocked(loadFromLocalStorage).mockReturnValue({ ok: true, value: { startIn: 'baseplate' } });
    expect(loadSettings().startIn).toBe('baseplate');
  });

  it('falls back to the last tool for a missing or unknown value', () => {
    vi.mocked(loadFromLocalStorage).mockReturnValue({ ok: true, value: {} });
    expect(loadSettings().startIn).toBe('last');
    vi.mocked(loadFromLocalStorage).mockReturnValue({ ok: true, value: { startIn: 'bins' } });
    expect(loadSettings().startIn).toBe('last');
  });
});

describe('loadSettings - split mode', () => {
  it('keeps a stored grid-line split', () => {
    vi.mocked(loadFromLocalStorage).mockReturnValue({
      ok: true,
      value: { splitMode: 'gridLines' },
    });
    expect(loadSettings().splitMode).toBe('gridLines');
  });

  it('falls back to equal pieces for a missing or unknown mode', () => {
    vi.mocked(loadFromLocalStorage).mockReturnValue({ ok: true, value: {} });
    expect(loadSettings().splitMode).toBe('equal');
    vi.mocked(loadFromLocalStorage).mockReturnValue({ ok: true, value: { splitMode: 'diagonal' } });
    expect(loadSettings().splitMode).toBe('equal');
  });
});

describe('loadSettings - filament price', () => {
  const savedPrice = (printSettings: Record<string, unknown>) => {
    vi.mocked(loadFromLocalStorage).mockReturnValue({ ok: true, value: { printSettings } });
    return loadSettings().printSettings.filamentCostPerKg;
  };

  it('reads the old default, 20 with no currency, as the typical price', () => {
    expect(savedPrice({ filamentCostPerKg: 20 })).toBeNull();
    expect(savedPrice({ filamentCostPerKg: 20, currency: null })).toBeNull();
  });

  it('keeps a typed price, and reads one that is not a price as the typical price', () => {
    expect(savedPrice({ filamentCostPerKg: 20, currency: 'GBP' })).toBe(20);
    expect(savedPrice({ filamentCostPerKg: 25 })).toBe(25);
    expect(savedPrice({ filamentCostPerKg: null })).toBeNull();
    expect(savedPrice({ filamentCostPerKg: 'cheap' })).toBeNull();
    expect(savedPrice({ filamentCostPerKg: -3 })).toBeNull();
  });
});

describe('loadSettings - currency', () => {
  it('keeps a stored currency code', () => {
    vi.mocked(loadFromLocalStorage).mockReturnValue({
      ok: true,
      value: { printSettings: { filamentCostPerKg: 3200, currency: 'JPY' } },
    });
    expect(loadSettings().printSettings).toMatchObject({
      filamentCostPerKg: 3200,
      currency: 'JPY',
    });
  });

  it('follows the region for settings saved without one, or with one that is not a code', () => {
    vi.mocked(loadFromLocalStorage).mockReturnValue({
      ok: true,
      value: { printSettings: { filamentCostPerKg: 25 } },
    });
    expect(loadSettings().printSettings.currency).toBeNull();
    vi.mocked(loadFromLocalStorage).mockReturnValue({
      ok: true,
      value: { printSettings: { currency: 'yen' } },
    });
    expect(loadSettings().printSettings.currency).toBeNull();
  });
});

describe('loadStoredSettings - malformed contents', () => {
  const store = (value: unknown): void => {
    vi.mocked(loadFromLocalStorage).mockReturnValue({ ok: true, value });
  };

  it.each(Object.keys(DEFAULT_SETTINGS))('reads the settings when %s is malformed', (key) => {
    for (const junk of [null, 7, 'x', true, [], [null], [7], [[]], {}, { a: null }]) {
      store({ [key]: junk });
      expect(loadStoredSettings()).not.toBeNull();
    }
  });

  it('keeps the good entries of a list that also has a bad one', () => {
    const category = { id: 'a', name: 'Tools', color: '#123456' };
    const field = { field: 'label', enabled: true };
    store({
      defaultCategories: [null, category],
      printViewSettings: { binListSortOrder: [null, field] },
    });

    const settings = loadStoredSettings();

    expect(settings?.defaultCategories).toEqual([category]);
    expect(settings?.printViewSettings.binListSortOrder[0]).toEqual(field);
  });
});
