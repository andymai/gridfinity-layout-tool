/**
 * Feature manifest declarations.
 *
 * Each constrainable feature registers how to check if it's enabled
 * and how to produce a partial BinParams that enables/disables it.
 * This is the foundation for the constraint engine's resolution logic.
 */

import {
  DEFAULT_FLOOR_PATTERN_CONFIG,
  DEFAULT_TRAY_BOTTOM,
  hasMountingMagnets,
  isNestingBase,
} from '@/shared/types/bin';
import type { FeatureKey, FeatureManifest } from './types';
import { regridCompartments } from '@/shared/utils/compartmentRemap';
import { defaultInteriorFilletMm, interiorFilletRadiusMm } from '@/shared/utils/interiorFillet';
import { raisedShapesBuild } from '@/shared/utils/raisedShapes';

/**
 * Complete registry of feature manifests.
 *
 * The compile-time exhaustiveness check below ensures every FeatureKey
 * has an entry. When adding a new FeatureKey, TypeScript will error
 * here until a manifest is provided.
 */
export const FEATURE_MANIFESTS: Record<FeatureKey, FeatureManifest> = {
  'base.halfSockets': {
    key: 'base.halfSockets',
    label: 'Half Sockets',
    isEnabled: (p) => p.base.halfSockets,
    apply: (p, enabled) => ({ base: { ...p.base, halfSockets: enabled } }),
  },

  'base.lightweight': {
    key: 'base.lightweight',
    label: 'Lightweight Floor',
    isEnabled: (p) => p.base.lightweight,
    apply: (p, enabled) => ({ base: { ...p.base, lightweight: enabled } }),
  },

  'base.detachableFeet': {
    key: 'base.detachableFeet',
    label: 'Detachable Feet',
    isEnabled: (p) => p.base.feet === 'detachable',
    // Turning it off DELETES the keys rather than writing a default: `params`
    // is hashed wholesale for the community fingerprint, so a bin that has
    // never used the feature must not start carrying its fields.
    apply: (p, enabled) => {
      if (enabled) return { base: { ...p.base, feet: 'detachable' as const } };
      const { feet: _feet, feetPinDiameter: _pin, ...rest } = p.base;
      return { base: rest };
    },
  },

  'base.magnet': {
    key: 'base.magnet',
    label: 'Magnet Holes',
    isEnabled: (p) => hasMountingMagnets(p.base),
    apply: (p, enabled) => {
      if (isNestingBase(p.base)) {
        return {
          base: {
            ...p.base,
            trayBottom: {
              ...(p.base.trayBottom ?? DEFAULT_TRAY_BOTTOM),
              attachment: enabled ? 'magnetic' : 'friction',
            },
          },
        };
      }
      const hasScrew = p.base.style === 'screw' || p.base.style === 'magnet_and_screw';
      const style = enabled
        ? hasScrew
          ? 'magnet_and_screw'
          : 'magnet'
        : hasScrew
          ? 'screw'
          : 'standard';
      return { base: { ...p.base, style } };
    },
  },

  'base.screw': {
    key: 'base.screw',
    label: 'Screw Holes',
    isEnabled: (p) => p.base.style === 'screw' || p.base.style === 'magnet_and_screw',
    apply: (p, enabled) => {
      const hasMagnet = p.base.style === 'magnet' || p.base.style === 'magnet_and_screw';
      const style = enabled
        ? hasMagnet
          ? 'magnet_and_screw'
          : 'screw'
        : hasMagnet
          ? 'magnet'
          : 'standard';
      return { base: { ...p.base, style } };
    },
  },

  'base.spacer': {
    key: 'base.spacer',
    label: 'Spacer',
    isEnabled: (p) => p.base.spacer,
    apply: (p, enabled) => ({ base: { ...p.base, spacer: enabled } }),
  },

  'base.tile': {
    key: 'base.tile',
    label: 'Tray',
    isEnabled: (p) => p.base.tile === true,
    // Sets the flag rather than omitting it: `mergeParams` spreads `base`, so a
    // patch cannot delete a key. Off must end up ABSENT, not `false`, or the
    // params fingerprint of every design that has no tray shifts — the
    // body-type commit path strips it on the way out, the same way it strips
    // `trayBottom`.
    apply: (p, enabled) => ({ base: { ...p.base, tile: enabled } }),
  },

  'base.flat': {
    key: 'base.flat',
    label: 'Flat Base',
    isEnabled: (p) => p.base.style === 'flat',
    apply: (p, enabled) => ({
      base: { ...p.base, style: enabled ? 'flat' : 'standard' },
    }),
  },

  'base.lid': {
    key: 'base.lid',
    label: 'Lid-compatible Bottom',
    isEnabled: (p) => p.base.style === 'lid',
    apply: (p, enabled) => ({
      base: { ...p.base, style: enabled ? 'lid' : 'standard' },
    }),
  },

  'style.slotted': {
    key: 'style.slotted',
    label: 'Slotted Style',
    isEnabled: (p) => p.style === 'slotted',
    apply: (_p, enabled) => ({ style: enabled ? 'slotted' : 'standard' }),
  },

  'style.solid': {
    key: 'style.solid',
    label: 'Solid Style',
    isEnabled: (p) => p.style === 'solid',
    apply: (_p, enabled) => ({ style: enabled ? 'solid' : 'standard' }),
  },

  compartments: {
    key: 'compartments',
    label: 'Compartments',
    isEnabled: (p) => p.compartments.cols > 1 || p.compartments.rows > 1,
    apply: (p, enabled) =>
      enabled
        ? {} // Enabling requires explicit grid size — no-op
        : { compartments: regridCompartments(p.compartments, 1, 1).compartments },
  },

  scoop: {
    key: 'scoop',
    label: 'Finger Scoop',
    isEnabled: (p) => p.scoop.enabled,
    apply: (p, enabled) => ({ scoop: { ...p.scoop, enabled } }),
  },

  interiorFillet: {
    key: 'interiorFillet',
    label: 'Interior Fillet',
    isEnabled: (p) => interiorFilletRadiusMm(p) > 0,
    // Off clears the key rather than writing 0, for the same fingerprint
    // reason as detachable feet.
    apply: (p, enabled) => ({
      interiorFilletMm: enabled ? defaultInteriorFilletMm(p.wallThickness) : undefined,
    }),
  },

  label: {
    key: 'label',
    label: 'Label Tabs',
    isEnabled: (p) => p.label.enabled,
    apply: (p, enabled) => ({ label: { ...p.label, enabled } }),
  },

  wallPattern: {
    key: 'wallPattern',
    label: 'Wall Patterns',
    isEnabled: (p) => p.wallPattern.enabled,
    apply: (p, enabled) => ({ wallPattern: { ...p.wallPattern, enabled } }),
  },

  floorPattern: {
    key: 'floorPattern',
    label: 'Floor Pattern',
    isEnabled: (p) => p.floorPattern?.enabled === true,
    apply: (p, enabled) => ({
      floorPattern: {
        // A design saved before the feature has no config to spread; the
        // pattern/scale defaults are re-derived by `migrateParams`, so an
        // omitted member here would be an invalid partial.
        ...(p.floorPattern ?? DEFAULT_FLOOR_PATTERN_CONFIG),
        enabled,
      },
    }),
  },

  inserts: {
    key: 'inserts',
    label: 'Floor Inserts',
    isEnabled: (p) => p.inserts.length > 0,
    apply: (_p, enabled) => (enabled ? {} : { inserts: [] }),
  },

  cutouts: {
    key: 'cutouts',
    label: 'Top Cutouts',
    isEnabled: (p) => p.cutouts.length > 0,
    apply: (_p, enabled) => (enabled ? {} : { cutouts: [] }),
  },

  raisedShapes: {
    key: 'raisedShapes',
    label: 'Raised Shapes',
    isEnabled: raisedShapesBuild,
    apply: (_p, enabled) => (enabled ? {} : { raisedShapes: undefined }),
  },

  slotConfig: {
    key: 'slotConfig',
    label: 'Divider Slots',
    isEnabled: (p) => p.slotConfig.x.enabled || p.slotConfig.y.enabled,
    apply: (p, enabled) =>
      enabled
        ? {} // Enabling requires axis selection — no-op
        : {
            slotConfig: {
              ...p.slotConfig,
              x: { ...p.slotConfig.x, enabled: false },
              y: { ...p.slotConfig.y, enabled: false },
            },
          },
  },

  wallCutouts: {
    key: 'wallCutouts',
    label: 'Wall cutouts',
    isEnabled: (p) => p.walls.enabled,
    apply: (p, enabled) => ({ walls: { ...p.walls, enabled } }),
  },

  handles: {
    key: 'handles',
    label: 'Handles',
    isEnabled: (p) => p.handles.enabled,
    apply: (p, enabled) => ({
      handles: { ...p.handles, enabled },
    }),
  },
};

// Compile-time exhaustiveness: ensures every FeatureKey has a manifest entry.
// If a new FeatureKey is added without a manifest, TypeScript errors here.
type _ExhaustiveCheck = keyof typeof FEATURE_MANIFESTS extends FeatureKey
  ? FeatureKey extends keyof typeof FEATURE_MANIFESTS
    ? true
    : never
  : never;
const _exhaustive: _ExhaustiveCheck = true;
void _exhaustive;
