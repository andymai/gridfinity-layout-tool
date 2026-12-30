import { describe, expect, it } from 'vitest';
import type { TFunction } from '@/i18n';
import { offPlateSettings, type PlateFacts } from './offPlateSettings';

const t: TFunction = (key, vars) => [key, ...Object.values(vars ?? {})].join(' ');
const PLAIN: PlateFacts = {
  onePiece: undefined,
  stackEnabled: false,
  mixedSizes: false,
  outlineActive: false,
};
const off = (id: string, facts: Partial<PlateFacts>) =>
  offPlateSettings({ ...PLAIN, ...facts }, t)(id);
const stack = { reason: 'help.off.turnOffFirst baseplate.stackPrint.enable', at: 'bp-stack' };
const sync = { reason: 'help.off.turnOffFirst baseplate.syncWithLayout', at: 'bp-sync' };

describe('offPlateSettings', () => {
  it.each([
    ['bp-magnet-holes', { stackEnabled: true }, stack],
    ['bp-solid-floor', { stackEnabled: true }, stack],
    ['bp-screws', { stackEnabled: true, mixedSizes: true }, stack],
    ['bp-mount-magnets', { stackEnabled: true }, stack],
    ['bp-eco-plate', { stackEnabled: true }, stack],
    ['bp-eco-plate', { stackEnabled: true, mixedSizes: true }, null],
    ['bp-corner-radius', { stackEnabled: true }, null],
    ['bp-corner-radius', { outlineActive: true }, sync],
    ['bp-screws', { outlineActive: true }, null],
    ['bp-connectors', { onePiece: 'onePiece' }, { reason: 'baseplate.connectors.onePiece' }],
    ['bp-connectors', { stackEnabled: true }, null],
  ] as const)('for %s with %o', (id, facts, expected) => {
    expect(off(id, facts)).toEqual(expected);
    expect(off(id, {})).toBeNull();
  });
});
