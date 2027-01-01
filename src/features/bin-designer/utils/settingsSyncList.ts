import { footWallMm, hasDetachableFeet, isEffectiveTile } from '@/features/bin-designer/types/base';
import { deriveBodyType } from '@/features/bin-designer/components/panel/BaseSection/bodyType';
import { interiorFilletRadiusMm } from '@/shared/utils/interiorFillet';
import { bodyOverhangEnabled } from '@/shared/utils/bodyShape';
import { pullTabUnavailableReason } from '@/shared/utils/pullTabPlan';
import { isSlottedBody } from '@/shared/utils/slotFreeWalls';
import {
  customShapeGate,
  detachableFeetLock,
  dividerPatternLock,
  floorPatternLock,
  footLatticeLocks,
  halfSocketsLock,
  handlesLock,
  interiorFilletLock,
  labelSocketLockFrom,
  labelSocketPlan,
  labelTabsLock,
  lidLock,
  lightweightLock,
  lowFrontUnavailable,
  magnetChamferLock,
  magnetLock,
  missingSlideTray,
  overhangFeetLock,
  overhangTaperLock,
  scoopLock,
  screwLock,
  slantUnavailable,
  wallCutoutsLock,
  wallLabelSlotProbe,
  wallLabelSlotsLockFrom,
  wallPatternLock,
} from './controlLocks';
import {
  withoutUndefined,
  set,
  setting,
  whileOn,
  engine,
  readWords,
  readLowFront,
  withFrontText,
  frontTextLostWith,
  holdsWords,
  carriedLabels,
  withLabels,
  hasDividers,
  hasWords,
  wordsLock,
  bodyTypeLock,
  readBodyType,
  writeBodyType,
  writeScrews,
  MAGNET_KEYS,
  magnetsOn,
  readMagnets,
  sameMagnets,
  writeMagnets,
  screwsOn,
  detachable,
  readLid,
  sameLid,
  holdsLid,
  writeLid,
  readOverhang,
  interiorStyleLock,
  topRimLock,
  slotsOn,
  wallSlots,
  pullTabOn,
  collarOf,
} from './settingsSyncParts';
import {
  buildsPockets,
  cutoutKeys,
  pocketsLock,
  pocketsLostWith,
  readPockets,
  writePockets,
} from './settingsSyncPockets';

/** Every setting that a sync can copy, in the order of the designer panel. */
export const SYNC_SETTING_LIST = [
  setting(
    'footprint',
    'shape',
    'binDesigner.settingsSync.footprint',
    [
      'width',
      'depth',
      'cellMask',
      'fractionalEdgeX',
      'fractionalEdgeY',
      'fractionalEdgeManualX',
      'fractionalEdgeManualY',
    ],
    {
      perBin: true,
      read: (p) => [p.width, p.depth, p.cellMask, p.fractionalEdgeX, p.fractionalEdgeY],
    }
  ),
  setting('height', 'shape', 'binDesigner.variants.field.height', ['height'], {
    perBin: true,
    // A base-only bin stands as tall as its floor, whatever its height says.
    read: (p) => (isEffectiveTile(p.base) ? null : p.height),
  }),
  setting('wallThickness', 'shape', 'binDesigner.wallThickness', ['wallThickness']),
  setting('extraWallHeight', 'shape', 'binDesigner.extraWallHeight', ['extraWallHeightMm'], {
    read: collarOf,
  }),
  setting('wallCutouts', 'shape', 'binDesigner.wallCutouts', ['walls'], {
    read: whileOn(
      (p) => p.walls.enabled,
      (p) => p.walls
    ),
    on: (p) => p.walls.enabled,
    lock: (p, { t }) => wallCutoutsLock(p, t),
  }),
  setting('handles', 'shape', 'binDesigner.handles', ['handles'], {
    read: whileOn(
      (p) => p.handles.enabled,
      (p) => p.handles
    ),
    on: (p) => p.handles.enabled,
    lock: (p, { t }) => handlesLock(p, t),
  }),
  setting('pullTab', 'shape', 'binDesigner.pullTab.title', ['pullTab'], {
    read: whileOn(pullTabOn, (p) => p.pullTab),
    on: pullTabOn,
    lock: (p, { t }) => {
      const reason = pullTabUnavailableReason(p);
      return reason === undefined ? undefined : t(reason);
    },
  }),
  setting('slant', 'shape', 'binDesigner.slant.title', ['slant'], {
    on: (p) => p.slant !== undefined,
    lock: (p, { t }) => slantUnavailable(p, t),
  }),
  setting('lowFront', 'shape', 'binDesigner.lowFront.title', ['lowFront'], {
    read: readLowFront,
    write: (target, source) => set(target, { lowFront: withFrontText(source.lowFront, target) }),
    on: (p) => p.lowFront !== undefined,
    lock: (p, { t }) => lowFrontUnavailable(p, t),
  }),
  setting('overhang', 'shape', 'binDesigner.overhang.title', ['overhang'], {
    perBin: true,
    read: readOverhang,
    on: bodyOverhangEnabled,
    lock: (p, { t }) =>
      (p.overhang?.feet === true ? overhangFeetLock(p, t) : undefined) ??
      (p.overhang?.taper !== undefined && p.overhang.taper.enabled !== false
        ? overhangTaperLock(p, t)
        : undefined),
  }),
  setting('printFit', 'shape', 'binDesigner.splitToFitBed', [
    'splitConnectors',
    'splitToFitBed',
    'splitMode',
  ]),

  setting(
    'topRim',
    'top',
    'binDesigner.base.section.stacking',
    [
      'base.stackingLip',
      'base.lipTip',
      'base.lipNotches',
      'base.rimFillet',
      'base.rimFilletRadius',
    ],
    { on: (p) => p.base.stackingLip || p.base.rimFillet === true, lock: topRimLock }
  ),
  setting('lid', 'top', 'binDesigner.lid.enable', ['lid'], {
    read: readLid,
    same: sameLid,
    holds: holdsLid,
    write: writeLid,
    on: (p) => p.lid.enabled,
    lock: (p, { t }) => lidLock(p, t),
  }),

  setting(
    'interiorStyle',
    'interior',
    'binDesigner.settingsSync.interiorStyle',
    ['style', 'base.solid'],
    { perBin: true, on: (p) => p.style !== 'standard', lock: interiorStyleLock }
  ),
  setting('compartments', 'interior', 'binDesigner.bento.dockTitle', ['compartments'], {
    perBin: true,
    read: ({ compartments: { compartmentTexts: _words, ...grid } }) => grid,
    write: (target, source) =>
      set(target, {
        compartments: withLabels(
          source.compartments,
          carriedLabels(target.compartments, source.compartments)
        ),
      }),
    on: hasDividers,
    lock: (p, { t }) => engine('compartments', p, t) ?? customShapeGate(p, t),
  }),
  setting(
    'removableDividers',
    'interior',
    'binDesigner.slottedInteriorSummary',
    ['slotConfig', 'dividerPieces'],
    {
      on: isSlottedBody,
      lock: (p, { t }) => engine('slotConfig', p, t),
      lostWith: (from, to) =>
        isSlottedBody(from) && !isSlottedBody(to) ? 'interiorStyle' : undefined,
    }
  ),
  setting('scoop', 'interior', 'binDesigner.fingerScoop', ['scoop'], {
    read: whileOn(
      (p) => p.scoop.enabled,
      (p) => p.scoop
    ),
    on: (p) => p.scoop.enabled,
    lock: (p, { t }) => customShapeGate(p, t) ?? scoopLock(p, t),
  }),
  setting('interiorFillet', 'interior', 'binDesigner.interiorFillet.label', ['interiorFilletMm'], {
    read: interiorFilletRadiusMm,
    on: (p) => interiorFilletRadiusMm(p) > 0,
    lock: (p, { t }) => interiorFilletLock(p, t),
  }),
  setting('labelTabs', 'interior', 'binDesigner.labelTabs', ['label'], {
    read: whileOn(
      (p) => p.label.enabled,
      ({ label: { rowTexts: _words, ...label } }) => label
    ),
    write: (target, source) =>
      set(target, {
        label: withoutUndefined({ ...source.label, rowTexts: target.label.rowTexts }),
      }),
    on: (p) => p.label.enabled,
    lock: (p, { t, nozzleSizeMm }) =>
      customShapeGate(p, t) ??
      labelTabsLock(p, t) ??
      (p.label.mode === 'socket'
        ? labelSocketLockFrom(labelSocketPlan(p, nozzleSizeMm), t)
        : undefined),
  }),
  setting('labelSlots', 'interior', 'binDesigner.walls.labelSlots.heading', ['wallLabelSlots'], {
    read: whileOn(slotsOn, wallSlots),
    on: slotsOn,
    lock: (p, { t, nozzleSizeMm }) =>
      wallLabelSlotsLockFrom(wallLabelSlotProbe(p, nozzleSizeMm), t),
  }),
  setting('slidingTray', 'interior', 'binDesigner.slideTray.title', ['slide'], {
    read: whileOn(
      (p) => p.slide.enabled,
      (p) => p.slide
    ),
    on: (p) => p.slide.enabled,
    lock: (p, { t }) => missingSlideTray(p, t),
  }),
  setting('cutouts', 'interior', 'binDesigner.cutoutEditor.boardCutouts', [...cutoutKeys, 'lid'], {
    perBin: true,
    read: readPockets,
    write: writePockets,
    on: buildsPockets,
    lock: pocketsLock,
    lostWith: pocketsLostWith,
  }),

  setting(
    'bodyType',
    'base',
    'binDesigner.base.bodyType',
    ['base.style', 'base.spacer', 'base.tile', 'base.trayBottom'],
    {
      read: readBodyType,
      write: writeBodyType,
      on: (p) => deriveBodyType(p.base) !== 'standard',
      lock: bodyTypeLock,
    }
  ),
  setting('magnets', 'base', 'binDesigner.base.magnetHoles', ['base.style', ...MAGNET_KEYS], {
    read: readMagnets,
    same: sameMagnets,
    write: writeMagnets,
    on: magnetsOn,
    lock: (p, { t }) =>
      magnetLock(p, t) ?? (p.base.magnetChamfer ? magnetChamferLock(p.base, t) : undefined),
  }),
  setting('screws', 'base', 'binDesigner.base.screwHoles', ['base.style', 'base.screwDiameter'], {
    read: (p) => [screwsOn(p), p.base.screwDiameter],
    write: writeScrews,
    on: screwsOn,
    lock: (p, { t }) => screwLock(p, t),
  }),
  setting('cornerHoles', 'base', 'binDesigner.settingsSync.cornerHoles', ['base.cornerHolesOnly'], {
    read: (p) => p.base.cornerHolesOnly === true,
  }),
  setting('halfSockets', 'base', 'binDesigner.halfSockets', ['base.halfSockets'], {
    on: (p) => p.base.halfSockets,
    lock: (p, { t }) => halfSocketsLock(p, t),
  }),
  setting(
    'footLattice',
    'base',
    'binDesigner.footLattice',
    ['base.footLatticeX', 'base.footLatticeY'],
    {
      read: ({ base }) => [base.footLatticeX ?? 'grid', base.footLatticeY ?? 'grid'],
      on: ({ base }) => base.footLatticeX === 'half' || base.footLatticeY === 'half',
      lock: (p, { t }) => {
        const { lockedX, lockedY, reasonKey } = footLatticeLocks(p);
        const inert =
          (lockedX && p.base.footLatticeX === 'half') ||
          (lockedY && p.base.footLatticeY === 'half');
        return inert && reasonKey !== null ? t(reasonKey) : undefined;
      },
    }
  ),
  setting(
    'lightweight',
    'base',
    'binDesigner.lightweight',
    ['base.lightweight', 'base.lightweightMode', 'base.footWallThickness'],
    {
      read: ({ base }) => {
        if (!base.lightweight) return false;
        return base.lightweightMode === 'underside' ? footWallMm(base) : 'interior';
      },
      on: (p) => p.base.lightweight,
      lock: (p, { t }) => lightweightLock(p, t),
    }
  ),
  setting(
    'detachableFeet',
    'base',
    'binDesigner.detachableFeet',
    ['base.feet', 'base.feetPinDiameter'],
    {
      read: whileOn(detachable, (p) => [p.base.feetPinDiameter]),
      on: (p) => hasDetachableFeet(p.base),
      lock: (p, { t }) => detachableFeetLock(p, t),
    }
  ),
  setting('floorPattern', 'base', 'binDesigner.base.floorPattern', ['floorPattern'], {
    read: whileOn(
      (p) => p.floorPattern?.enabled === true,
      (p) => p.floorPattern
    ),
    on: (p) => p.floorPattern?.enabled === true,
    lock: (p, { t }) => floorPatternLock(p, t),
  }),
  setting('floorTexture', 'base', 'binDesigner.floorTexture.title', ['floorTexture'], {
    on: (p) => p.floorTexture !== undefined,
  }),
  setting('wallTexture', 'appearance', 'binDesigner.wallTexture.title', ['wallTexture'], {
    on: (p) => p.wallTexture !== undefined,
  }),

  setting('textStyle', 'text', 'binDesigner.settingsSync.textStyle', ['textDefaults'], {
    perBin: true,
  }),
  setting(
    'words',
    'text',
    'binDesigner.settingsSync.words',
    ['surfaceText', 'label', 'compartments', 'labelList', 'lowFront'],
    {
      perBin: true,
      read: readWords,
      holds: holdsWords,
      write: (target, source) =>
        set(target, {
          surfaceText: source.surfaceText,
          labelList: source.labelList,
          lowFront: withFrontText(target.lowFront, source),
          label: withoutUndefined({ ...target.label, rowTexts: source.label.rowTexts }),
          compartments: withLabels(
            target.compartments,
            carriedLabels(source.compartments, target.compartments)
          ),
        }),
      on: hasWords,
      lock: wordsLock,
      lostWith: frontTextLostWith,
    }
  ),

  setting('wallPattern', 'appearance', 'binDesigner.walls.pattern.label', ['wallPattern'], {
    read: whileOn(
      (p) => p.wallPattern.enabled,
      (p) => p.wallPattern
    ),
    on: (p) => p.wallPattern.enabled,
    lock: (p, { t }) =>
      wallPatternLock(p, t) ??
      (p.wallPattern.dividers === true && hasDividers(p) ? dividerPatternLock(p, t) : undefined),
  }),
  setting('colors', 'appearance', 'binDesigner.group.colors', ['featureColors']),
] as const;

export type SyncSettingId = (typeof SYNC_SETTING_LIST)[number]['id'];
