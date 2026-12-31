import { describe, expect, it } from 'vitest';
import { DEFAULT_BIN_PARAMS } from '@/features/bin-designer/constants/defaults';
import type { BinParams } from '@/features/bin-designer/types';
import type { TFunction } from '@/i18n';
import type { OffSetting } from '@/shared/help/shownOffSettings';
import {
  isDesignerControlAvailable,
  isDesignerOptionAvailable,
  type ControlAvailabilityContext,
} from './controlAvailability';
import { DESIGNER_CONTROL_SEARCH, DESIGNER_OPTION_RECORDS } from './designerControlRegistry';
import { offSettings } from './offSettings';
import { groupForControl } from '@/features/bin-designer/settingsManifest';

const t: TFunction = (key, vars) => (vars ? `${key} ${Object.values(vars).join()}` : key);
const ALL: ControlAvailabilityContext = {
  style: 'standard',
  hasText: true,
  splitOptionsShown: true,
  slideTrayEnabled: true,
  lidEnabled: true,
  scanAvailable: true,
  toolSetAvailable: true,
};
const off = (
  id: string,
  over: Partial<BinParams> = {},
  ctx: Partial<ControlAvailabilityContext> = {},
  halfGridMode = false
): OffSetting | null =>
  offSettings(
    { ...DEFAULT_BIN_PARAMS, ...over },
    { ...ALL, ...ctx },
    { nozzleSizeMm: 0.4, shapeEditorOpen: false, halfGridMode },
    t
  )(id);

describe('offSettings', () => {
  it('says nothing about a setting that works', () => {
    for (const id of ['bd-dimensions', 'opt-magnets', 'bd-wall-cutouts', 'bd-lid', 'opt-font']) {
      expect(off(id), id).toBeNull();
    }
  });

  it('gives the reason that the panel shows at a locked control, which is where to go', () => {
    expect(off('bd-knife-rest')).toEqual({ reason: 'binDesigner.knifeRest.needsSlots' });
    const flat = { ...DEFAULT_BIN_PARAMS.base, style: 'flat' as const };
    expect(off('opt-screws', { base: flat })?.reason).toBeTruthy();
    expect(off('opt-screws', { base: flat })?.at).toBeUndefined();
  });

  it.each([
    [
      'bd-label-tabs',
      { style: 'solid' },
      'help.off.setInterior binDesigner.interior.standard.title',
      'bd-interior',
    ],
    [
      'opt-lid-attachment',
      { lidEnabled: false },
      'help.off.turnOnFirst binDesigner.lid.enable',
      'bd-lid',
    ],
    ['opt-font', { hasText: false }, 'help.off.addText', 'bd-wall-text'],
    ['opt-split-to-fit-bed', { splitOptionsShown: false }, 'help.off.onePiece', 'bd-print-fit'],
  ] as const)('sends %s to the control to change first', (id, ctx, reason, at) => {
    expect(off(id, {}, ctx)).toEqual({ reason, at });
  });

  const disabled = { enabled: false };
  const walls = { ...DEFAULT_BIN_PARAMS.walls, ...disabled };
  const label = { ...DEFAULT_BIN_PARAMS.label, ...disabled };
  const grid = 'help.off.setInterior binDesigner.interior.standard.title';
  const lid = 'help.off.turnOnFirst binDesigner.lid.enable';
  const text = 'help.off.addText';
  const onePiece = 'help.off.onePiece';
  const cutouts = 'help.off.setInterior binDesigner.interior.solid.title';
  const turnOn = (key: string): string => `help.off.turnOnFirst ${key}`;
  const tabs = turnOn('help.target.binDesigner.labelTabs.title');
  it.each([
    ['bd-label-tabs', {}, { style: 'solid' }, grid, 'bd-interior'],
    ['opt-exact-sizes', {}, { style: 'solid' }, grid, 'bd-interior'],
    ['opt-label-support', {}, { style: 'solid' }, grid, 'bd-interior'],
    ['opt-label-mode', {}, { style: 'solid' }, grid, 'bd-interior'],
    ['opt-label-edges', {}, { style: 'solid' }, grid, 'bd-interior'],
    ['bd-lid-grip', {}, { lidEnabled: false }, lid, 'bd-lid'],
    ['bd-lid-text', {}, { lidEnabled: false }, lid, 'bd-lid'],
    ['opt-lid-attachment', {}, { lidEnabled: false }, lid, 'bd-lid'],
    ['opt-lid-grip', {}, { lidEnabled: false }, lid, 'bd-lid'],
    ['opt-lid-top-surface', {}, { lidEnabled: false }, lid, 'bd-lid'],
    ['opt-lid-texture', {}, { lidEnabled: false }, lid, 'bd-lid'],
    ['opt-lid-extra-height', {}, { lidEnabled: false }, lid, 'bd-lid'],
    ['bd-type', {}, { hasText: false }, text, 'bd-wall-text'],
    ['opt-font', {}, { hasText: false }, text, 'bd-wall-text'],
    ['opt-text-mode', {}, { hasText: false }, text, 'bd-wall-text'],
    ['opt-split-to-fit-bed', {}, { splitOptionsShown: false }, onePiece, 'bd-print-fit'],
    ['opt-split-connectors', {}, { splitOptionsShown: false }, onePiece, 'bd-print-fit'],
    ['opt-wall-connectors', {}, { splitOptionsShown: false }, onePiece, 'bd-print-fit'],
    ['place/center-in-bin', {}, {}, cutouts, 'bd-interior'],
    ['place/cut-depth', {}, {}, cutouts, 'bd-interior'],
    ['opt-label-support', { label }, {}, tabs, 'bd-label-tabs'],
    ['opt-label-mode', { label }, {}, tabs, 'bd-label-tabs'],
    ['opt-label-edges', { label }, {}, tabs, 'bd-label-tabs'],
    [
      'opt-corner-holes',
      {},
      {},
      turnOn('binDesigner.base.magnetHoles'),
      'bd-base',
      'bd-magnet-holes',
    ],
    [
      'opt-open-side',
      { walls },
      {},
      turnOn('help.target.binDesigner.wallCutouts.title'),
      'bd-wall-cutouts',
    ],
    ['opt-taper', {}, {}, turnOn('binDesigner.overhang.title'), 'bd-overhang'],
    [
      'opt-fractional-edge',
      {},
      {},
      turnOn('binDesigner.halfBinMode'),
      'bd-dimensions',
      'bd-half-grid',
    ],
  ] satisfies [
    string,
    Partial<BinParams>,
    Partial<ControlAvailabilityContext>,
    string,
    string,
    string?,
  ][])(
    'gives the reason of %s and the control to change first',
    (id, params, ctx, reason, at, mark?: string) => {
      expect(off(id, params, ctx)).toEqual({ reason, at, mark });
      expect(groupForControl(at)).toBeDefined();
    }
  );

  it('names the switch for a detail that shows only while the switch is on', () => {
    const label = { ...DEFAULT_BIN_PARAMS.label, enabled: false };
    expect(off('opt-label-mode', { label })?.reason).toMatch(/^help\.off\.turnOnFirst/);
    expect(off('opt-label-mode', { label: { ...label, enabled: true } })).toBeNull();
    expect(off('opt-corner-holes')?.reason).toBe(
      'help.off.turnOnFirst binDesigner.base.magnetHoles'
    );
  });

  it('gives the lock of the switch above it, where that switch cannot be turned on either', () => {
    const label = { ...DEFAULT_BIN_PARAMS.label, enabled: false };
    const tabs = off('bd-label-tabs', { label, height: 1 });
    expect(tabs?.reason).toBe('binDesigner.labelTabsUnavailableMinHeight');
    expect(off('opt-label-mode', { label, height: 1 })).toEqual({ ...tabs, at: 'bd-label-tabs' });
    const flat = { ...DEFAULT_BIN_PARAMS.base, style: 'flat' as const };
    expect(off('opt-corner-holes', { base: flat })).toEqual({
      ...off('opt-magnets', { base: flat }),
      at: 'bd-base',
      mark: 'bd-magnet-holes',
    });
  });

  it('sends Open side, the taper and the half-unit edge to the switch that shows them', () => {
    const walls = { ...DEFAULT_BIN_PARAMS.walls, enabled: true };
    expect(off('opt-open-side')?.reason).toBe(
      'help.off.turnOnFirst help.target.binDesigner.wallCutouts.title'
    );
    expect(off('opt-open-side', { walls })).toBeNull();
    const none = { ...walls.left, enabled: false };
    expect(off('opt-open-side', { walls: { ...walls, left: none, right: none } })).toEqual({
      reason: 'binDesigner.wallCutouts.openSideNeedsWall',
    });

    const overhang = { left: 2, right: 0, front: 0, back: 0, feet: false };
    expect(off('opt-taper')?.reason).toBe('help.off.turnOnFirst binDesigner.overhang.title');
    expect(off('opt-taper', { overhang })).toBeNull();

    expect(off('opt-fractional-edge')?.reason).toBe('help.off.turnOnFirst binDesigner.halfBinMode');
    expect(off('opt-fractional-edge', { width: 2.5 })).toBeNull();
    expect(off('opt-fractional-edge', {}, {}, true)).toBeNull();
  });

  it('has a reason and a way in for every setting that the panel can leave out', () => {
    const solidCannot = { ...DEFAULT_BIN_PARAMS, style: 'solid' as const };
    const none: ControlAvailabilityContext = {
      style: 'solid',
      hasText: false,
      splitOptionsShown: false,
      slideTrayEnabled: true,
      lidEnabled: false,
      scanAvailable: true,
      toolSetAvailable: true,
    };
    const sections = DESIGNER_CONTROL_SEARCH.map(({ controlId }) => controlId).filter(
      (id) => !isDesignerControlAvailable(id, none)
    );
    const options = DESIGNER_OPTION_RECORDS.filter(
      (option) => !isDesignerOptionAvailable(option, none)
    ).map(({ id }) => id);
    expect(sections.length + options.length).toBeGreaterThan(5);
    for (const id of [...sections, ...options]) {
      expect(off(id, solidCannot, none)?.at, id).toMatch(/^bd-/);
    }
  });
});
