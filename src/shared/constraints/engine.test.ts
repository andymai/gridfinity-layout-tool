/**
 * Constraint engine tests.
 *
 * Tests the core resolution algorithm, feature status queries,
 * and all known constraint rules using real BinParams.
 */

import { describe, it, expect } from 'vitest';
import type { BinParams } from '@/shared/types/bin';
import { DEFAULT_BIN_PARAMS } from '@/shared/constants/bin';
import type { FeatureKey } from './types';
import { FEATURE_MANIFESTS } from './features';
import {
  resolveConstraints,
  getFeatureStatus,
  getAllFeatureStatuses,
  isFeatureActive,
} from './engine';
import { CONSTRAINT_RULES } from './rules';
import { DEFAULT_TRAY_BOTTOM } from '@/shared/types/bin';

// =============================================================================
// Helpers
// =============================================================================

/** Create params with specific overrides for testing. */
function makeParams(overrides: Partial<BinParams> = {}): BinParams {
  return {
    ...DEFAULT_BIN_PARAMS,
    ...overrides,
    base: { ...DEFAULT_BIN_PARAMS.base, ...(overrides.base ?? {}) },
    compartments: { ...DEFAULT_BIN_PARAMS.compartments, ...(overrides.compartments ?? {}) },
    scoop: { ...DEFAULT_BIN_PARAMS.scoop, ...(overrides.scoop ?? {}) },
    label: { ...DEFAULT_BIN_PARAMS.label, ...(overrides.label ?? {}) },
    wallPattern: { ...DEFAULT_BIN_PARAMS.wallPattern, ...(overrides.wallPattern ?? {}) },
    slotConfig: {
      ...DEFAULT_BIN_PARAMS.slotConfig,
      ...(overrides.slotConfig ?? {}),
      x: {
        ...DEFAULT_BIN_PARAMS.slotConfig.x,
        ...(overrides.slotConfig?.x ?? {}),
      },
      y: {
        ...DEFAULT_BIN_PARAMS.slotConfig.y,
        ...(overrides.slotConfig?.y ?? {}),
      },
    },
  };
}

// =============================================================================
// =============================================================================

describe('FEATURE_MANIFESTS', () => {
  it('covers all FeatureKey values', () => {
    const allKeys: FeatureKey[] = [
      'base.halfSockets',
      'base.magnet',
      'base.screw',
      'base.flat',
      'base.lid',
      'style.slotted',
      'style.solid',
      'compartments',
      'scoop',
      'label',
      'wallPattern',
      'inserts',
      'cutouts',
      'slotConfig',
    ];
    for (const key of allKeys) {
      expect(FEATURE_MANIFESTS[key]).toBeDefined();
      expect(FEATURE_MANIFESTS[key].key).toBe(key);
    }
  });

  it('isEnabled matches expected default state', () => {
    const params = makeParams();
    expect(FEATURE_MANIFESTS['base.halfSockets'].isEnabled(params)).toBe(false);
    expect(FEATURE_MANIFESTS['base.magnet'].isEnabled(params)).toBe(false);
    expect(FEATURE_MANIFESTS['base.screw'].isEnabled(params)).toBe(false);
    expect(FEATURE_MANIFESTS['base.flat'].isEnabled(params)).toBe(false);
    expect(FEATURE_MANIFESTS['style.slotted'].isEnabled(params)).toBe(false);
    expect(FEATURE_MANIFESTS['style.solid'].isEnabled(params)).toBe(false);
    expect(FEATURE_MANIFESTS.scoop.isEnabled(params)).toBe(false);
    expect(FEATURE_MANIFESTS.label.isEnabled(params)).toBe(false);
    expect(FEATURE_MANIFESTS.wallPattern.isEnabled(params)).toBe(false);
    expect(FEATURE_MANIFESTS.cutouts.isEnabled(params)).toBe(false);
    expect(FEATURE_MANIFESTS.inserts.isEnabled(params)).toBe(false);
    // Default slotConfig has x.enabled=true (vertical dividers default on)
    expect(FEATURE_MANIFESTS.slotConfig.isEnabled(params)).toBe(true);
  });

  it('apply toggles base.magnet correctly with screw interaction', () => {
    const base = makeParams();
    // Enable magnet
    const withMagnet = { ...base, ...FEATURE_MANIFESTS['base.magnet'].apply(base, true) };
    expect(withMagnet.base.style).toBe('magnet');

    // Enable screw while magnet is on
    const withBoth = {
      ...withMagnet,
      base: { ...withMagnet.base, ...FEATURE_MANIFESTS['base.screw'].apply(withMagnet, true).base },
    };
    expect(withBoth.base.style).toBe('magnet_and_screw');

    // Disable magnet, screw stays
    const screwOnly = {
      ...withBoth,
      base: { ...withBoth.base, ...FEATURE_MANIFESTS['base.magnet'].apply(withBoth, false).base },
    };
    expect(screwOnly.base.style).toBe('screw');
  });
});

// =============================================================================
// Constraint Resolution: Base Constraints
// =============================================================================

describe('resolveConstraints — base constraints', () => {
  it('treats Nesting corner magnets as mounting without changing the body type', () => {
    const params = makeParams({
      base: {
        ...DEFAULT_BIN_PARAMS.base,
        style: 'lid',
        trayBottom: { ...DEFAULT_TRAY_BOTTOM, floorAtBed: true, attachment: 'friction' },
      },
    });
    expect(getFeatureStatus(params, 'base.magnet').available).toBe(true);
    expect(getFeatureStatus(params, 'base.screw').available).toBe(false);
    const on = resolveConstraints(params, { feature: 'base.magnet', enabled: true }).params;
    expect(FEATURE_MANIFESTS['base.magnet'].isEnabled(on)).toBe(true);
    expect(on.base.style).toBe('lid');
    expect(on.base.trayBottom?.floorAtBed).toBe(true);
    expect(getFeatureStatus(on, 'floorPattern').available).toBe(true);
    const custom: BinParams = { ...on, cellMask: { cols: 2, rows: 2, cells: [1, 1, 1, 0] } };
    expect(getFeatureStatus(custom, 'base.magnet').available).toBe(false);
    expect(getFeatureStatus(custom, 'floorPattern').available).toBe(false);
    const off = resolveConstraints(on, { feature: 'base.magnet', enabled: false }).params;
    expect(FEATURE_MANIFESTS['base.magnet'].isEnabled(off)).toBe(false);
    expect(off.base.style).toBe('lid');
    expect(off.base.trayBottom?.floorAtBed).toBe(true);
  });
  it('names the chosen lid-mating body in the half-socket and lightweight reasons', () => {
    const lidMating = (floorAtBed: boolean) =>
      makeParams({
        base: {
          ...DEFAULT_BIN_PARAMS.base,
          style: 'lid',
          trayBottom: { ...DEFAULT_TRAY_BOTTOM, floorAtBed },
        },
      });

    const nesting = lidMating(true);
    expect(getFeatureStatus(nesting, 'base.halfSockets').reason).toBe(
      'binDesigner.base.nesting.disablesHalfSockets'
    );
    expect(getFeatureStatus(nesting, 'base.lightweight').reason).toBe(
      'binDesigner.base.nesting.disablesShelling'
    );
    expect(getFeatureStatus(nesting, 'base.spacer').reason).toBe(
      'binDesigner.base.nesting.disablesShelling'
    );

    const raised = lidMating(false);
    expect(getFeatureStatus(raised, 'base.halfSockets').reason).toBe(
      'binDesigner.lidBaseDisablesHalfSockets'
    );
    expect(getFeatureStatus(raised, 'base.lightweight').reason).toBe(
      'binDesigner.lidBaseDisablesShelling'
    );
    expect(getFeatureStatus(raised, 'base.spacer').reason).toBe(
      'binDesigner.lidBaseDisablesShelling'
    );
  });
  it('half sockets + magnet coexist (magnets use original cell layout)', () => {
    const params = makeParams({ base: { ...DEFAULT_BIN_PARAMS.base, style: 'magnet' } });
    const result = resolveConstraints(params, {
      feature: 'base.halfSockets',
      enabled: true,
    });

    expect(result.params.base.halfSockets).toBe(true);
    expect(result.params.base.style).toBe('magnet');
    expect(result.autoDisabled).toHaveLength(0);
  });

  it('half sockets + magnet_and_screw coexist', () => {
    const params = makeParams({
      base: { ...DEFAULT_BIN_PARAMS.base, style: 'magnet_and_screw' },
    });
    const result = resolveConstraints(params, {
      feature: 'base.halfSockets',
      enabled: true,
    });

    expect(result.params.base.halfSockets).toBe(true);
    expect(result.params.base.style).toBe('magnet_and_screw');
    expect(result.autoDisabled).toHaveLength(0);
  });

  it('enabling magnet preserves half sockets', () => {
    const params = makeParams({
      base: { ...DEFAULT_BIN_PARAMS.base, halfSockets: true },
    });
    const result = resolveConstraints(params, {
      feature: 'base.magnet',
      enabled: true,
    });

    expect(result.params.base.style).toBe('magnet');
    expect(result.params.base.halfSockets).toBe(true);
    expect(result.autoDisabled).toHaveLength(0);
  });

  it('enabling flat replaces magnet_and_screw style', () => {
    const params = makeParams({
      base: {
        ...DEFAULT_BIN_PARAMS.base,
        style: 'magnet_and_screw',
        halfSockets: false,
      },
    });
    const result = resolveConstraints(params, {
      feature: 'base.flat',
      enabled: true,
    });

    expect(result.params.base.style).toBe('flat');
    expect(result.params.base.halfSockets).toBe(false);
    // Magnet/screw are off because flat.apply() replaces the style directly,
    // not through constraint auto-disable. The params are correct either way.
    expect(FEATURE_MANIFESTS['base.magnet'].isEnabled(result.params)).toBe(false);
    expect(FEATURE_MANIFESTS['base.screw'].isEnabled(result.params)).toBe(false);
  });

  it('enabling magnet on flat base replaces flat style', () => {
    const params = makeParams({
      base: { ...DEFAULT_BIN_PARAMS.base, style: 'flat' },
    });
    const result = resolveConstraints(params, {
      feature: 'base.magnet',
      enabled: true,
    });

    expect(result.params.base.style).toBe('magnet');
    // Flat is off because magnet.apply() replaces the style directly
    expect(FEATURE_MANIFESTS['base.flat'].isEnabled(result.params)).toBe(false);
  });

  it('enabling a one-way-blocked feature is a no-op', () => {
    // Scoop is blocked by slotted (one-way — enabling scoop can't disable slotted)
    const params = makeParams({ style: 'slotted' });
    const result = resolveConstraints(params, {
      feature: 'scoop',
      enabled: true,
    });

    // Should return original params unchanged
    expect(result.params.scoop.enabled).toBe(false);
    expect(result.params.style).toBe('slotted');
    expect(result.autoDisabled).toHaveLength(0);
  });

  it('disabling a feature does not cascade', () => {
    const params = makeParams({
      base: { ...DEFAULT_BIN_PARAMS.base, halfSockets: true },
    });
    const result = resolveConstraints(params, {
      feature: 'base.halfSockets',
      enabled: false,
    });

    expect(result.params.base.halfSockets).toBe(false);
    expect(result.autoDisabled).toHaveLength(0);
  });
});

// =============================================================================
// Constraint Resolution: Style Constraints
// =============================================================================

describe('resolveConstraints — style constraints', () => {
  it('setting slotted disables compartments, label, scoop', () => {
    const params = makeParams({
      scoop: { enabled: true, radius: 'auto' },
      label: { ...DEFAULT_BIN_PARAMS.label, enabled: true },
      compartments: { ...DEFAULT_BIN_PARAMS.compartments, cols: 2, rows: 2, cells: [0, 1, 2, 3] },
    });
    const result = resolveConstraints(params, {
      feature: 'style.slotted',
      enabled: true,
    });

    expect(result.params.style).toBe('slotted');
    expect(result.params.scoop.enabled).toBe(false);
    expect(result.params.label.enabled).toBe(false);
    expect(result.params.compartments.cols).toBe(1);
    expect(result.autoDisabled).toContain('scoop');
    expect(result.autoDisabled).toContain('label');
    expect(result.autoDisabled).toContain('compartments');
  });

  it('setting solid disables cavity features and forces base.solid', () => {
    const params = makeParams({
      scoop: { enabled: true, radius: 'auto' },
      wallPattern: { enabled: true, pattern: 'honeycomb' },
    });
    const result = resolveConstraints(params, {
      feature: 'style.solid',
      enabled: true,
    });

    expect(result.params.style).toBe('solid');
    expect(result.params.base.solid).toBe(true);
    expect(result.params.scoop.enabled).toBe(false);
    expect(result.params.wallPattern.enabled).toBe(false);
    expect(result.autoDisabled).toContain('scoop');
    expect(result.autoDisabled).toContain('wallPattern');
  });

  it('switching from solid to standard clears base.solid via implication', () => {
    const params = makeParams({
      style: 'solid',
      base: { ...DEFAULT_BIN_PARAMS.base, solid: true },
    });
    const result = resolveConstraints(params, {
      feature: 'style.solid',
      enabled: false,
    });

    expect(result.params.style).toBe('standard');
    expect(result.params.base.solid).toBe(false);
  });

  it('slotted and solid are mutually exclusive', () => {
    const params = makeParams({ style: 'slotted' });
    const result = resolveConstraints(params, {
      feature: 'style.solid',
      enabled: true,
    });

    expect(result.params.style).toBe('solid');
    // Slotted is off because solid.apply() replaces the style directly
    expect(FEATURE_MANIFESTS['style.slotted'].isEnabled(result.params)).toBe(false);
  });
});

// =============================================================================
// Constraint Resolution: Dynamic Constraints
// =============================================================================

describe('resolveConstraints — spacer (issue #2869)', () => {
  it('enabling a spacer clears every floor-dependent feature at once', () => {
    const params = makeParams({
      compartments: { ...DEFAULT_BIN_PARAMS.compartments, cols: 3, rows: 2 },
      scoop: { ...DEFAULT_BIN_PARAMS.scoop, enabled: true },
      label: { ...DEFAULT_BIN_PARAMS.label, enabled: true },
      base: { ...DEFAULT_BIN_PARAMS.base, style: 'magnet' },
    });

    const { params: resolved } = resolveConstraints(params, {
      feature: 'base.spacer',
      enabled: true,
    });

    expect(resolved.base.spacer).toBe(true);
    expect(resolved.compartments.cols).toBe(1);
    expect(resolved.compartments.rows).toBe(1);
    expect(resolved.scoop.enabled).toBe(false);
    expect(resolved.label.enabled).toBe(false);
    // No floor for a magnet pad to stand on.
    expect(resolved.base.style).toBe('standard');
  });

  it('keeps the feet and the stacking lip — the riser has to seat and be seated on', () => {
    const params = makeParams({ base: { ...DEFAULT_BIN_PARAMS.base, stackingLip: true } });
    const { params: resolved } = resolveConstraints(params, {
      feature: 'base.spacer',
      enabled: true,
    });
    expect(resolved.base.stackingLip).toBe(true);
    expect(resolved.base.style).not.toBe('flat');
  });

  it('a flat base blocks the spacer (nothing to open through)', () => {
    const params = makeParams({ base: { ...DEFAULT_BIN_PARAMS.base, style: 'flat' } });
    const status = getFeatureStatus(params, 'base.spacer');
    expect(status.available).toBe(false);
    expect(status.reason).toBe('binDesigner.flatFloorDisablesSpacer');
  });

  it('stays reachable from a fully-designed bin — it is a mode switch', () => {
    // One-way from the interior features (the `style.solid` precedent): greying
    // the toggle out would leave the user hand-clearing each one first.
    for (const overrides of [
      { compartments: { ...DEFAULT_BIN_PARAMS.compartments, cols: 2, rows: 1 } },
      { scoop: { ...DEFAULT_BIN_PARAMS.scoop, enabled: true } },
      { label: { ...DEFAULT_BIN_PARAMS.label, enabled: true } },
      { style: 'solid' as const },
      { style: 'slotted' as const },
    ]) {
      const params = makeParams(overrides);
      expect(getFeatureStatus(params, 'base.spacer').available, JSON.stringify(overrides)).toBe(
        true
      );
      const { params: resolved } = resolveConstraints(params, {
        feature: 'base.spacer',
        enabled: true,
      });
      expect(resolved.base.spacer, JSON.stringify(overrides)).toBe(true);
    }
  });

  it('a spacer blocks the lightweight toggle it already implies', () => {
    const params = makeParams({ base: { ...DEFAULT_BIN_PARAMS.base, spacer: true } });
    expect(getFeatureStatus(params, 'base.lightweight').available).toBe(false);
    expect(getFeatureStatus(params, 'base.magnet').available).toBe(false);
    expect(getFeatureStatus(params, 'floorPattern').available).toBe(false);
  });

  it('turning the spacer back off is not blocked by what it disabled', () => {
    const params = makeParams({ base: { ...DEFAULT_BIN_PARAMS.base, spacer: true } });
    const { params: resolved } = resolveConstraints(params, {
      feature: 'base.spacer',
      enabled: false,
    });
    expect(resolved.base.spacer).toBe(false);
  });
});

describe('resolveConstraints — dynamic constraints', () => {
  it('wall pattern disabled when all walls slotted', () => {
    const params = makeParams({
      style: 'slotted',
      wallPattern: { enabled: true, pattern: 'honeycomb' },
      slotConfig: {
        ...DEFAULT_BIN_PARAMS.slotConfig,
        x: { enabled: true, pitch: 20 },
        y: { enabled: true, pitch: 20 },
      },
    });

    const status = getFeatureStatus(params, 'wallPattern');
    expect(status.available).toBe(false);
    expect(status.reason).toBe('binDesigner.walls.pattern.allSlotted');
  });

  it.each([true, false])(
    'wall pattern available on a custom slot grid, whose dividers can carry it, with both directions %s',
    (enabled) => {
      const params = makeParams({
        style: 'slotted',
        slotConfig: {
          ...DEFAULT_BIN_PARAMS.slotConfig,
          x: { enabled, pitch: 20 },
          y: { enabled, pitch: 20 },
          layout: 'custom',
          customGrid: { cols: 2, rows: 1, cells: [0, 1] },
        },
      });
      expect(getFeatureStatus(params, 'wallPattern').available).toBe(true);
    }
  );

  it('wall pattern available when only some walls slotted', () => {
    const params = makeParams({
      style: 'slotted',
      slotConfig: {
        ...DEFAULT_BIN_PARAMS.slotConfig,
        x: { enabled: true, pitch: 20 },
        y: { enabled: false, pitch: 20 },
      },
    });

    const status = getFeatureStatus(params, 'wallPattern');
    // Still blocked by the solid/slotted constraint? No — slotted doesn't disable wallPattern
    // Only "all walls slotted" disables it, and style.solid disables it
    expect(status.available).toBe(true);
  });

  it('handles disabled when both slot axes claim every wall', () => {
    const params = makeParams({
      style: 'slotted',
      slotConfig: {
        ...DEFAULT_BIN_PARAMS.slotConfig,
        x: { enabled: true, pitch: 20 },
        y: { enabled: true, pitch: 20 },
      },
    });

    const status = getFeatureStatus(params, 'handles');
    expect(status.available).toBe(false);
    expect(status.reason).toBe('binDesigner.handles.unavailableSlotted');
  });

  it('handles available when one slot axis leaves a wall pair free', () => {
    const xOnly = makeParams({
      style: 'slotted',
      slotConfig: {
        ...DEFAULT_BIN_PARAMS.slotConfig,
        x: { enabled: true, pitch: 20 },
        y: { enabled: false, pitch: 20 },
      },
    });
    const yOnly = makeParams({
      style: 'slotted',
      slotConfig: {
        ...DEFAULT_BIN_PARAMS.slotConfig,
        x: { enabled: false, pitch: 20 },
        y: { enabled: true, pitch: 20 },
      },
    });

    expect(getFeatureStatus(xOnly, 'handles').available).toBe(true);
    expect(getFeatureStatus(yOnly, 'handles').available).toBe(true);
  });

  it('handles available on a nesting base, which takes no slots at all', () => {
    const params = makeParams({
      style: 'slotted',
      base: {
        ...DEFAULT_BIN_PARAMS.base,
        style: 'lid',
        trayBottom: { ...DEFAULT_TRAY_BOTTOM, floorAtBed: true },
      },
      slotConfig: {
        ...DEFAULT_BIN_PARAMS.slotConfig,
        x: { enabled: true, pitch: 20 },
        y: { enabled: true, pitch: 20 },
      },
    });

    // `handleBuilder` cuts every wall here, so the panel must not claim otherwise.
    expect(getFeatureStatus(params, 'handles').available).toBe(true);
  });

  it('handles disabled on a custom slot grid, where any wall can hold slots', () => {
    const params = makeParams({
      style: 'slotted',
      slotConfig: {
        ...DEFAULT_BIN_PARAMS.slotConfig,
        x: { enabled: false, pitch: 20 },
        y: { enabled: false, pitch: 20 },
        layout: 'custom',
        customGrid: { cols: 2, rows: 1, cells: [0, 1] },
      },
    });

    const status = getFeatureStatus(params, 'handles');
    expect(status.available).toBe(false);
  });
});

// =============================================================================
// Feature Status Queries
// =============================================================================

describe('getFeatureStatus', () => {
  it('returns available=true for unconstrained features', () => {
    const params = makeParams();
    const status = getFeatureStatus(params, 'scoop');
    expect(status.available).toBe(true);
    expect(status.reason).toBeUndefined();
    expect(status.conflicts).toHaveLength(0);
  });

  it('returns available=false with reason for constrained features', () => {
    const params = makeParams({ style: 'slotted' });
    const status = getFeatureStatus(params, 'scoop');
    expect(status.available).toBe(false);
    expect(status.reason).toBe('binDesigner.fingerScoopUnavailableSlotted');
    expect(status.conflicts).toContain('style.slotted');
  });

  it('returns enabled=true for active features', () => {
    const params = makeParams({ scoop: { enabled: true, radius: 'auto' } });
    const status = getFeatureStatus(params, 'scoop');
    expect(status.enabled).toBe(true);
  });
});

describe('getAllFeatureStatuses', () => {
  it('returns statuses for all features', () => {
    const params = makeParams();
    const statuses = getAllFeatureStatuses(params);

    const allKeys = Object.keys(FEATURE_MANIFESTS) as FeatureKey[];
    expect(statuses.size).toBe(allKeys.length);
    for (const key of allKeys) {
      expect(statuses.has(key)).toBe(true);
    }
  });
});

describe('isFeatureActive', () => {
  it('returns false for disabled feature', () => {
    expect(isFeatureActive(makeParams(), 'scoop')).toBe(false);
  });

  it('returns true for enabled unconstrained feature', () => {
    const params = makeParams({ scoop: { enabled: true, radius: 'auto' } });
    expect(isFeatureActive(params, 'scoop')).toBe(true);
  });

  it('returns false for enabled but constrained feature', () => {
    // Scoop enabled but style is slotted — constrained
    const params = makeParams({
      style: 'slotted',
      scoop: { enabled: true, radius: 'auto' },
    });
    expect(isFeatureActive(params, 'scoop')).toBe(false);
  });
});

// =============================================================================
// =============================================================================

describe('implication rules', () => {
  it('solid style forces base.solid=true', () => {
    const params = makeParams();
    const result = resolveConstraints(params, {
      feature: 'style.solid',
      enabled: true,
    });
    expect(result.params.base.solid).toBe(true);
  });

  it('leaving solid style clears base.solid', () => {
    const params = makeParams({
      style: 'solid',
      base: { ...DEFAULT_BIN_PARAMS.base, solid: true },
    });
    const result = resolveConstraints(params, {
      feature: 'style.solid',
      enabled: false,
    });
    expect(result.params.base.solid).toBe(false);
  });
});

// =============================================================================
// Validation
// =============================================================================

// =============================================================================
// =============================================================================

describe('resolution idempotency', () => {
  it('resolving twice produces the same result', () => {
    const params = makeParams({
      base: { ...DEFAULT_BIN_PARAMS.base, style: 'magnet_and_screw' },
      scoop: { enabled: true, radius: 'auto' },
    });
    const first = resolveConstraints(params, {
      feature: 'style.solid',
      enabled: true,
    });
    const second = resolveConstraints(first.params, {
      feature: 'style.solid',
      enabled: true,
    });

    expect(JSON.stringify(first.params)).toBe(JSON.stringify(second.params));
  });
});

// =============================================================================
// =============================================================================

describe('constraint rule coverage', () => {
  it('every rule has a non-empty description', () => {
    for (const rule of CONSTRAINT_RULES) {
      expect(rule.description.length).toBeGreaterThan(0);
    }
  });

  it('every rule has a valid source FeatureKey', () => {
    const validKeys = new Set(Object.keys(FEATURE_MANIFESTS));
    for (const rule of CONSTRAINT_RULES) {
      expect(validKeys.has(rule.source)).toBe(true);
    }
  });

  it('every rule disables only valid FeatureKeys', () => {
    const validKeys = new Set(Object.keys(FEATURE_MANIFESTS));
    for (const rule of CONSTRAINT_RULES) {
      for (const disabled of rule.disables) {
        expect(validKeys.has(disabled)).toBe(true);
      }
    }
  });

  it('no rule disables its own source', () => {
    for (const rule of CONSTRAINT_RULES) {
      expect(rule.disables).not.toContain(rule.source);
    }
  });
});

// The base-only bin is the spacer's complement: the floor and feet stay and the
// wall collapses to zero. Everything that lived on a wall or needed interior
// depth goes; the lip and its colour zones are the point of the mode and stay.
describe('resolveConstraints — base-only bin', () => {
  const enableTray = (params: BinParams) =>
    resolveConstraints(params, { feature: 'base.tile', enabled: true }).params;

  it('clears wall-dependent and depth-dependent features on the way in', () => {
    const designed = makeParams({
      base: { ...DEFAULT_BIN_PARAMS.base, tile: false },
      scoop: { ...DEFAULT_BIN_PARAMS.scoop, enabled: true },
      label: { ...DEFAULT_BIN_PARAMS.label, enabled: true },
    });
    const resolved = enableTray(designed);
    expect(resolved.base.tile).toBe(true);
    expect(resolved.scoop.enabled).toBe(false);
    expect(resolved.label.enabled).toBe(false);
  });

  // The tray's body is its floor slab, so the lip is a free choice on top of it:
  // on for a plate that still stacks, off for a bare tile. A deliberate `false`
  // must survive the mode switch rather than be silently overridden.
  it('leaves the stacking lip alone', () => {
    const lipless = makeParams({
      base: { ...DEFAULT_BIN_PARAMS.base, stackingLip: false },
    });
    expect(enableTray(lipless).base.stackingLip).toBe(false);
  });

  // Feet + floor + no-floor cancels to nothing at all, so the pair is mutual
  // rather than the one-way mode switch the interior features get. Mutual means
  // BLOCKED, not silently overridden: the engine's post-check returns the params
  // untouched, so the user turns the spacer off deliberately rather than having
  // a mode swapped out from under them.
  it('clears the spacer on the way in', () => {
    const spacer = makeParams({ base: { ...DEFAULT_BIN_PARAMS.base, spacer: true } });
    const resolved = enableTray(spacer);
    expect(resolved.base.tile).toBe(true);
    expect(resolved.base.spacer).toBe(false);
  });

  it('blocks the spacer while a tray is on', () => {
    const tray = makeParams({ base: { ...DEFAULT_BIN_PARAMS.base, tile: true } });
    expect(getFeatureStatus(tray, 'base.spacer').available).toBe(false);
  });

  // `resolveConstraints` writes `tile: false` when a rule auto-disables the tray,
  // and the fingerprint hazard is the same one the absent-by-default design
  // exists to avoid: an ordinary bin that once tried the mode must hash
  // identically to one that never did. The engine leaves the residue (a patch
  // cannot delete a key through `mergeParams`); `useBaseSection.commit` strips
  // it on every path, which is why the strip does not live in `toggleTile`.
  it('leaves a tile:false residue for the caller to strip when auto-disabled', () => {
    const tray = makeParams({ base: { ...DEFAULT_BIN_PARAMS.base, tile: true } });
    const toFlat = resolveConstraints(tray, { feature: 'base.flat', enabled: true }).params;
    expect(toFlat.base.style).toBe('flat');
    expect(toFlat.base.tile).not.toBe(true);
  });

  it('is unavailable on a base with no feet to stand on', () => {
    const flat = makeParams({ base: { ...DEFAULT_BIN_PARAMS.base, style: 'flat' } });
    expect(getFeatureStatus(flat, 'base.tile').available).toBe(false);
  });
});

/**
 * The relief mode splits three rule pairs. Each pair fires for the interior
 * mode and not for the underside one, and the two DIRECTIONS read different
 * predicates: the forward rule asks whether the relief is built, the reverse
 * one whether it is selected — because the reverse rule fires while lightweight
 * is still off, which is the only way a bin that already has a scoop can reach
 * the mode at all.
 */
describe('underside lightweight relief (#3524)', () => {
  const underside = { ...DEFAULT_BIN_PARAMS.base, lightweightMode: 'underside' as const };

  it('lets a bin that already has a scoop turn the feature on', () => {
    const scooped = makeParams({ scoop: { ...DEFAULT_BIN_PARAMS.scoop, enabled: true } });
    // Interior is the default, so the toggle is blocked exactly as before...
    expect(getFeatureStatus(scooped, 'base.lightweight').available).toBe(false);
    // ...and selecting the relief is what unblocks it. If this ever fails the
    // feature is unreachable for the case it exists for.
    const withMode = makeParams({
      scoop: { ...DEFAULT_BIN_PARAMS.scoop, enabled: true },
      base: underside,
    });
    expect(getFeatureStatus(withMode, 'base.lightweight').available).toBe(true);
  });

  it('keeps the scoop, drainage holes and cutouts when the relief is on', () => {
    const params = makeParams({
      scoop: { ...DEFAULT_BIN_PARAMS.scoop, enabled: true },
      floorPattern: { enabled: true, pattern: 'round', scale: 0.5 },
      base: { ...underside, lightweight: true },
    });
    expect(getFeatureStatus(params, 'scoop').available).toBe(true);
    expect(getFeatureStatus(params, 'floorPattern').available).toBe(true);
    expect(getFeatureStatus(params, 'cutouts').available).toBe(true);
  });

  it('still clears them for the interior mode', () => {
    const params = makeParams({
      scoop: { ...DEFAULT_BIN_PARAMS.scoop, enabled: true },
      floorPattern: { enabled: true, pattern: 'round', scale: 0.5 },
      base: { ...DEFAULT_BIN_PARAMS.base, lightweight: true },
    });
    expect(getFeatureStatus(params, 'scoop').available).toBe(false);
    expect(getFeatureStatus(params, 'floorPattern').available).toBe(false);
  });

  // Floor inserts are the pair that does NOT split: the relief leaves the floor
  // a bare `wallThickness` with open air under it, so a recess holes it.
  it('rules out floor inserts in both modes', () => {
    for (const base of [
      { ...DEFAULT_BIN_PARAMS.base, lightweight: true },
      { ...underside, lightweight: true },
    ]) {
      expect(getFeatureStatus(makeParams({ base }), 'inserts').available).toBe(false);
    }
  });

  it('unlocks a base-only bin, in this mode only', () => {
    const tile = makeParams({ base: { ...DEFAULT_BIN_PARAMS.base, tile: true } });
    expect(getFeatureStatus(tile, 'base.lightweight').available).toBe(false);
    const tileRelieved = makeParams({ base: { ...underside, tile: true } });
    expect(getFeatureStatus(tileRelieved, 'base.lightweight').available).toBe(true);
    // The spacer half of the old bundled rule is untouched.
    expect(getFeatureStatus(tileRelieved, 'base.spacer').available).toBe(false);
  });

  // The flag is inert without a socket, so the mode must not buy anything on a
  // base that has no feet to shell.
  it('does not unblock lightweight on a socketless base', () => {
    for (const style of ['flat', 'lid'] as const) {
      const params = makeParams({ base: { ...underside, style } });
      expect(getFeatureStatus(params, 'base.lightweight').available).toBe(false);
    }
  });

  // A spacer's floor is punched through by definition; honouring the mode there
  // would close the hole that makes it a spacer.
  it('does not apply to a spacer', () => {
    const params = makeParams({ base: { ...underside, spacer: true } });
    expect(getFeatureStatus(params, 'base.lightweight').available).toBe(false);
  });
});

/**
 * Detachable feet are refused exactly one pairing, and merely inert with the
 * rest. The spacer case is the one that produces an invalid solid rather than a
 * pointless setting, so it is the one the engine has to hold.
 */
describe('detachable feet', () => {
  const detachable = { ...DEFAULT_BIN_PARAMS.base, feet: 'detachable' as const };

  it('is available on an ordinary bin', () => {
    expect(getFeatureStatus(makeParams({}), 'base.detachableFeet').available).toBe(true);
  });

  it('is refused on a spacer, whose feet are all that hold it together', () => {
    const spacer = makeParams({ base: { ...DEFAULT_BIN_PARAMS.base, spacer: true } });
    expect(getFeatureStatus(spacer, 'base.detachableFeet').available).toBe(false);
  });

  it('leaves the feet-shaping settings alone rather than blocking them', () => {
    // They describe where integral feet fall, which this mode answers its own
    // way, so they are superseded rather than contradictory. Blocking them here
    // would clear a user's settings for nothing.
    const params = makeParams({ base: detachable });
    expect(getFeatureStatus(params, 'base.halfSockets').available).toBe(true);
    expect(getFeatureStatus(params, 'base.lightweight').available).toBe(true);
  });

  it('reports itself as enabled only when the mode is actually selected', () => {
    expect(getFeatureStatus(makeParams({ base: detachable }), 'base.detachableFeet').enabled).toBe(
      true
    );
    expect(getFeatureStatus(makeParams({}), 'base.detachableFeet').enabled).toBe(false);
  });
});

// =============================================================================
// Interior fillet: an absent key is off
// =============================================================================

describe('resolveConstraints — interior fillet', () => {
  it('turning it on writes the default radius for the wall', () => {
    const result = resolveConstraints(makeParams(), { feature: 'interiorFillet', enabled: true });
    expect(result.params.interiorFilletMm).toBe(2.5);
  });

  it('turning it off clears the key rather than writing 0', () => {
    const result = resolveConstraints(makeParams({ interiorFilletMm: 3 }), {
      feature: 'interiorFillet',
      enabled: false,
    });
    expect(result.params.interiorFilletMm).toBeUndefined();
    expect(JSON.stringify(result.params)).not.toContain('interiorFilletMm');
  });

  it('switching to slotted keeps it, on the outer walls', () => {
    const result = resolveConstraints(makeParams({ interiorFilletMm: 3 }), {
      feature: 'style.slotted',
      enabled: true,
    });
    expect(result.autoDisabled).not.toContain('interiorFillet');
    expect(result.params.interiorFilletMm).toBe(3);
  });

  it('is available on a slotted bin, and turning it on keeps the slots', () => {
    const slotted = makeParams({ style: 'slotted' });
    expect(getFeatureStatus(slotted, 'interiorFillet').available).toBe(true);
    const result = resolveConstraints(slotted, { feature: 'interiorFillet', enabled: true });
    expect(result.params.style).toBe('slotted');
    expect(result.params.interiorFilletMm).toBe(2.5);
  });

  it('an interior lightweight floor clears it, and it blocks that floor in turn', () => {
    const lite = resolveConstraints(makeParams({ interiorFilletMm: 3 }), {
      feature: 'base.lightweight',
      enabled: true,
    });
    expect(lite.params.interiorFilletMm).toBeUndefined();

    const blocked = getFeatureStatus(makeParams({ interiorFilletMm: 3 }), 'base.lightweight');
    expect(blocked.available).toBe(false);
  });

  it('leaves the underside relief alone', () => {
    const params = makeParams({
      interiorFilletMm: 3,
      base: { ...DEFAULT_BIN_PARAMS.base, lightweightMode: 'underside' },
    });
    const result = resolveConstraints(params, { feature: 'base.lightweight', enabled: true });
    expect(result.params.interiorFilletMm).toBe(3);
  });
});

describe('raised shapes and the floor pattern', () => {
  const peg = {
    id: 'p',
    shape: 'circle',
    x: 10,
    y: 10,
    width: 8,
    depth: 8,
    cutDepth: 10,
    rotation: 0,
    cornerRadius: 0,
    label: '',
    groupId: null,
  } as const;
  const pattern = { enabled: true, pattern: 'round', scale: 0.5 } as const;

  it('locks the floor pattern while raised shapes build', () => {
    const status = getFeatureStatus(makeParams({ raisedShapes: [peg] }), 'floorPattern');
    expect(status.available).toBe(false);
    expect(status.reason).toBe('binDesigner.raisedShapesDisableFloorPattern');
  });

  it('leaves the pattern free when the list cannot build', () => {
    const inert = makeParams({
      raisedShapes: [peg],
      base: { ...DEFAULT_BIN_PARAMS.base, tile: true },
    });
    expect(FEATURE_MANIFESTS.raisedShapes.isEnabled(inert)).toBe(false);
    expect(
      CONSTRAINT_RULES.filter((r) => r.source === 'raisedShapes').some((r) => r.when(inert))
    ).toBe(false);
  });

  it('leaves the pattern free when every shape is hidden', () => {
    const status = getFeatureStatus(
      makeParams({ raisedShapes: [{ ...peg, hidden: true }] }),
      'floorPattern'
    );
    expect(status.available).toBe(true);
  });

  it('refuses to turn the pattern on over raised shapes, and keeps the shapes', () => {
    const params = makeParams({ raisedShapes: [peg] });
    const result = resolveConstraints(params, { feature: 'floorPattern', enabled: true });
    expect(result.params).toBe(params);
  });

  it('keeps raised shapes when a style switch locks the pattern instead', () => {
    const params = makeParams({ raisedShapes: [peg], floorPattern: pattern });
    const result = resolveConstraints(params, { feature: 'style.solid', enabled: true });
    expect(result.params.raisedShapes).toEqual([peg]);
    expect(result.autoDisabled).not.toContain('raisedShapes');
  });

  it('clears the list when asked to turn raised shapes off', () => {
    const params = makeParams({ raisedShapes: [peg] });
    const result = resolveConstraints(params, { feature: 'raisedShapes', enabled: false });
    // Written through as undefined, so `setParams` clears the store's list.
    expect('raisedShapes' in result.params).toBe(true);
    expect(result.params.raisedShapes).toBeUndefined();
  });
});
