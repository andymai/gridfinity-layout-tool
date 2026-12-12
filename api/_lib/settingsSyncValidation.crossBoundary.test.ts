/**
 * The synced-settings bounds are hand-copied from the client, since api/
 * cannot import src/ at runtime. A bound that drifts makes an honest push 400
 * on every edit, or lets the server store a value the client refuses.
 */
import { describe, expect, it } from 'vitest';
import {
  isCurrencyCode as clientCurrencyCode,
  PRINT_SETTINGS_CONSTRAINTS,
} from '../../src/shared/printSettings/printSettings';
import { CONSTRAINTS } from '../../src/core/constants';
import { SPLIT_MODES } from '../../src/shared/utils/splitPositions';
import { SYNCED_PRINT_SETTING_KEYS } from '../../src/core/store/syncedSettings';
import {
  isCurrencyCode,
  PRINT_BED_BOUNDS,
  PRINT_SETTING_BOUNDS,
  VALID_SPLIT_MODES,
} from './settingsSyncValidation';

describe('synced settings bounds match the client', () => {
  it('print settings', () => {
    const c = PRINT_SETTINGS_CONSTRAINTS;
    expect(PRINT_SETTING_BOUNDS).toEqual({
      filamentCostPerKg: { min: c.COST_MIN, max: c.COST_MAX },
      layerHeightMm: { min: c.LAYER_HEIGHT_MIN, max: c.LAYER_HEIGHT_MAX },
      infillPercent: { min: c.INFILL_MIN, max: c.INFILL_MAX },
      nozzleSizeMm: { min: c.NOZZLE_SIZE_MIN, max: c.NOZZLE_SIZE_MAX },
      maxPrintHeightMm: { min: c.MAX_PRINT_HEIGHT_MIN, max: c.MAX_PRINT_HEIGHT_MAX },
    });
  });

  it('covers every print setting the client syncs', () => {
    expect(Object.keys(PRINT_SETTING_BOUNDS).sort()).toEqual([...SYNCED_PRINT_SETTING_KEYS].sort());
  });

  it('takes the currency codes that the client takes', () => {
    for (const value of [
      'EUR',
      'JPY',
      'XOF',
      'eur',
      'EURO',
      'EU',
      '',
      ' EUR',
      5,
      null,
      undefined,
    ]) {
      expect(isCurrencyCode(value)).toBe(clientCurrencyCode(value));
    }
  });

  it('print bed and split mode', () => {
    expect(PRINT_BED_BOUNDS).toEqual({
      min: CONSTRAINTS.PRINT_BED_MM_MIN,
      max: CONSTRAINTS.PRINT_BED_MM_MAX,
    });
    expect([...VALID_SPLIT_MODES]).toEqual([...SPLIT_MODES]);
  });
});
