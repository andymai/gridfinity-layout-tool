/**
 * Section 3 of the baseplate panel: connectors, magnet holes, solid floor,
 * mount-down screw holes, and corner radius. While stacking, magnets, the solid
 * floor and the screws are stripped so they hide, but connectors stay reachable
 * (dovetail styles stack fine) and corner rounding stays too, since a radius
 * now shapes the stacked tiles. The group only renders when it still has
 * content, so it never shows as an empty collapsible group.
 */

import { useLayoutEffect } from 'react';
import { useSettingsStore } from '@/core/store/settings';
import { useLayoutStore } from '@/core/store/layout';
import {
  SOLID_FLOOR_DEFAULT_MM,
  SOLID_FLOOR_MIN_MM,
  SOLID_FLOOR_MAX_MM,
  SCREW_HOLE_DEFAULT_DIAMETER_MM,
  SCREW_HOLE_MIN_DIAMETER_MM,
  SCREW_HOLE_MAX_DIAMETER_MM,
  SCREW_HEAD_MIN_DIAMETER_MM,
  SCREW_HEAD_MAX_DIAMETER_MM,
  SCREW_COUNTERBORE_DEFAULT_DEPTH_MM,
  SCREW_COUNTERBORE_MAX_DEPTH_MM,
  SCREWS_PER_PIECE_DEFAULT,
  SCREWS_PER_PIECE_MIN,
  SCREWS_PER_PIECE_MAX,
  SCREW_EDGE_INSET_CELLS_DEFAULT,
  SCREW_EDGE_INSET_CELLS_MIN,
  SCREW_EDGE_INSET_CELLS_MAX,
  MOUNT_MAGNET_DEFAULT_DIAMETER_MM,
  MOUNT_MAGNET_DEFAULT_DEPTH_MM,
  MOUNT_MAGNET_MIN_DEPTH_MM,
  MOUNT_MAGNET_MAX_DEPTH_MM,
  MOUNT_MAGNETS_PER_PIECE_DEFAULT,
  MOUNT_MAGNETS_PER_PIECE_MIN,
  MOUNT_MAGNETS_PER_PIECE_MAX,
} from '@/core/baseplateDefaults';
import { NOZZLE_BASELINE } from '@/shared/printSettings/connectorScaling';
import {
  defaultScrewHeadDiameter,
  resolveScrewHeadDiameter,
} from '@/shared/generation/screwHolePlan';
import { useCurrentLocale, useTranslation } from '@/i18n';
import { showOffSettings } from '@/shared/help/shownOffSettings';
import { StickyGroupHeader } from '@/shared/components/StickyGroupHeader';
import { PanelSection } from '@/shared/components/PanelSection';
import { SettingsRow } from '@/shared/components/SettingsRow';
import { FeatureToggle } from '@/shared/components/FeatureToggle';
import { LabelInfo } from '@/shared/components/InfoDot';
import { MagnetFitFields } from '@/shared/components/MagnetFitFields';
import { SegmentedControl, SliderInput } from '@/design-system';
import { useBaseplatePageStore } from '../../store/baseplatePageStore';
import { FeatureTip } from '../FeatureTip';
import { CornerRadiusControl } from './CornerRadiusControl';
import { ConnectorSampleButton } from './ConnectorSampleButton';
import { ConnectorPicker } from './ConnectorPicker';
import type { ConnectorChoice } from './ConnectorPicker';
import { isSeatedConnectorStyle } from '@/shared/types/bin';
import { maxCornerRadiusMm } from '../../utils/buildFullParams';
import { maxMountMagnetDepthForPlate } from '../../utils/mountMagnetFit';
import { snapClipFitsPlate } from '../../utils/snapClipFit';
import {
  connectorLockReason,
  connectorLocks,
  everyConnectorLock,
  onePieceLock,
} from '../../utils/connectorLocks';
import {
  exportedParams,
  mountMagnetsTooDeep,
  outerSlotGaps,
  seatedStyleHasNoRoom as seatedStyleLacksRoom,
  snapClipTooThin as snapClipTooThinFor,
} from '../../utils/plateWarnings';
import {
  MOUNT_MAGNET_HOLE_LIMITS,
  mountMagnetPatch,
  PLATE_MAGNET_HOLE_LIMITS,
  plateMagnetPatch,
} from '../../utils/newPlateParams';
import { mountMagnetsWith, screwHolesWith } from '../../utils/plateSwitches';
import { usePlateScrewPadMm } from '../../hooks/usePlateScrewPadMm';
import type {
  MountMagnetParams,
  ScrewCellCorner,
  ScrewHeadStyle,
  ScrewHoleParams,
} from '@/core/types';
import { Stepper } from '@/design-system/Stepper';
import {
  CONNECTOR_FIT_OFFSET_MIN,
  CONNECTOR_FIT_OFFSET_MAX,
  CONNECTOR_FIT_OFFSET_STEP,
} from '@/shared/constants/connectors';
import { mm } from '@/core/types';
import { magnetChamferBlocker } from '@/shared/generation/magnetHoleStyle';
import { splitMagnetHole } from '@/shared/utils/magnetFit';
import { offPlateSettings } from './offPlateSettings';
import { PLATE_CONTROL } from './plateControls';
import {
  finishBaseplateParamsDrag,
  previewBaseplateParam as previewParam,
  previewBaseplateParams as previewParams,
  updateBaseplateParam as updateParam,
  updateBaseplateParams as updateParams,
  useBaseplatePanelDerived,
} from './panelState';

const SIDE_LABEL = {
  paddingLeft: 'baseplate.paddingLeft',
  paddingRight: 'baseplate.paddingRight',
  paddingFront: 'baseplate.paddingFront',
  paddingBack: 'baseplate.paddingBack',
};

/** Snap a connector fit offset to its step and clamp to the allowed range,
 * absorbing IEEE-754 drift from repeated ±0.05 button clicks. */
function snapConnectorFitOffset(value: number): number {
  const snapped = Math.round(value / CONNECTOR_FIT_OFFSET_STEP) * CONNECTOR_FIT_OFFSET_STEP;
  const clamped = Math.max(CONNECTOR_FIT_OFFSET_MIN, Math.min(CONNECTOR_FIT_OFFSET_MAX, snapped));
  // Round to 2dp so values like 0.30000000000000004 don't leak into the UI/cache.
  return Math.round(clamped * 100) / 100;
}

/** Signed label for the connector fit offset, e.g. "+0.05", "0". The "mm" unit is rendered outside the stepper. */
function formatConnectorFitOffset(value: number): string {
  if (value === 0) return '0';
  const sign = value > 0 ? '+' : '−'; // U+2212 minus for typographic consistency
  return `${sign}${Math.abs(value)}`;
}

export function BaseSection() {
  const t = useTranslation();
  const locale = useCurrentLocale();
  const {
    baseplateParams,
    stackEnabled,
    outlineActive,
    perimeterShaped,
    totalWidthMm,
    totalDepthMm,
  } = useBaseplatePanelDerived();
  const tiling = useBaseplatePageStore((s) => s.tiling);
  const exportFormat = useBaseplatePageStore((s) => s.exportFileNameConfig.format);
  const nozzleSizeMm = useSettingsStore((s) => s.settings.printSettings.nozzleSizeMm);
  const lowProfileBase = useLayoutStore((s) => s.layout.lowProfileBase === true);
  const screwPadMm = usePlateScrewPadMm(undefined, exportFormat);

  const onePiece = tiling && perimeterShaped ? onePieceLock(tiling) : undefined;
  const mixedSizes = baseplateParams.stackPrint?.mixedSizes === true;
  // Before a jump that waits for these rows can land and ask for the reason.
  useLayoutEffect(
    () =>
      showOffSettings(() =>
        offPlateSettings({ onePiece, stackEnabled, mixedSizes, outlineActive }, t)
      ),
    [onePiece, stackEnabled, mixedSizes, outlineActive, t]
  );

  // Render when the section has any content: connectors (once the split is
  // planned), magnets/floor (not stacking), or the corner-radius control (no
  // drawn shape), which shows under stacking too.
  if (tiling === null && stackEnabled && outlineActive) return null;

  const screwHoles = baseplateParams.screwHoles;
  const screwHolesOn = screwHoles?.enabled === true;
  const screwDiameter = screwHoles?.diameter ?? mm(SCREW_HOLE_DEFAULT_DIAMETER_MM);
  const screwHeadStyle: ScrewHeadStyle = screwHoles?.headStyle ?? 'countersink';
  const screwsPerPiece = screwHoles?.screwsPerPiece ?? SCREWS_PER_PIECE_DEFAULT;
  const screwSummary = t('baseplate.screwHoles.summary', {
    diameter: screwDiameter,
    count: screwsPerPiece,
  });
  const chamferBlocker = magnetChamferBlocker({
    lightweight: baseplateParams.lightweight !== false,
    solidFloor: baseplateParams.solidFloor,
    magnetDepth: baseplateParams.magnetDepth,
  });
  const chamferReason =
    chamferBlocker === 'hollowFloor'
      ? t('baseplate.magnetChamferLightweight')
      : chamferBlocker === 'shallowHole'
        ? t('baseplate.magnetChamferShallow')
        : undefined;

  const updateScrewHoles = (patch: Partial<ScrewHoleParams>): void => {
    updateParam('screwHoles', screwHolesWith(screwHoles, patch));
  };
  const previewScrewHoles = (patch: Partial<ScrewHoleParams>): void => {
    previewParam('screwHoles', screwHolesWith(screwHoles, patch));
  };

  const mountMagnets = baseplateParams.mountMagnets;
  const mountMagnetsOn = mountMagnets?.enabled === true;
  const mountMagnetDiameter = mountMagnets?.diameter ?? mm(MOUNT_MAGNET_DEFAULT_DIAMETER_MM);
  const mountMagnetDepth = mountMagnets?.depth ?? mm(MOUNT_MAGNET_DEFAULT_DEPTH_MM);
  const mountMagnetsPerPiece = mountMagnets?.perPiece ?? MOUNT_MAGNETS_PER_PIECE_DEFAULT;
  const mountMagnetMaxDepth = maxMountMagnetDepthForPlate(
    baseplateParams,
    mountMagnetDiameter,
    lowProfileBase,
    screwPadMm
  );
  const magnetSummary = t('common.magnetFit.summary', {
    diameter: splitMagnetHole(baseplateParams.magnetDiameter, baseplateParams.magnetClearance)
      .magnet,
    depth: baseplateParams.magnetDepth,
  });
  const mountMagnetSummary = t('baseplate.mountMagnets.summary', {
    diameter: splitMagnetHole(mountMagnetDiameter, mountMagnets?.clearance).magnet,
    depth: mountMagnetDepth,
    count: mountMagnetsPerPiece,
  });

  const updateMountMagnets = (patch: Partial<MountMagnetParams>): void => {
    updateParam('mountMagnets', mountMagnetsWith(mountMagnets, patch));
  };
  const previewMountMagnets = (patch: Partial<MountMagnetParams>): void => {
    previewParam('mountMagnets', mountMagnetsWith(mountMagnets, patch));
  };

  const exported = exportedParams(baseplateParams, exportFormat);
  const snapClipFits = snapClipFitsPlate(exported, lowProfileBase, nozzleSizeMm, screwPadMm);
  const connectorLock =
    tiling === null
      ? {}
      : connectorLocks({
          stored: baseplateParams,
          tiling,
          shaped: perimeterShaped,
          stackActive: stackEnabled,
          snapClipFits,
        });
  const allConnectorsLock = everyConnectorLock(connectorLock);
  const connectorDisabledOptions: Partial<Record<ConnectorChoice, string>> = Object.fromEntries(
    Object.entries(connectorLock).map(([style, lock]) => [style, connectorLockReason(lock, t)])
  );
  // A seated style stays on while some seam has a boundary, but a one-cell seam
  // still gets no key or clip, so the warning names that seam too.
  const seatedStyleHasNoRoom = seatedStyleLacksRoom(
    baseplateParams,
    tiling,
    stackEnabled,
    snapClipFits
  );
  const snapClipTooThin = snapClipTooThinFor(
    baseplateParams,
    tiling,
    perimeterShaped,
    stackEnabled,
    snapClipFits
  );
  const slotGaps = outerSlotGaps(baseplateParams, tiling, perimeterShaped, stackEnabled);
  const mountMagnetsOverDepth = mountMagnetsTooDeep(exported, lowProfileBase, screwPadMm) !== null;

  const connectorsTip = <FeatureTip tip="connectors" feature={t('baseplate.connectors.label')} />;

  const summaryParts: string[] = [];
  if (!stackEnabled && baseplateParams.magnetHoles) {
    summaryParts.push(magnetSummary);
  }
  if (!stackEnabled && screwHolesOn) {
    summaryParts.push(screwSummary);
  }
  if (!stackEnabled && mountMagnetsOn) {
    summaryParts.push(mountMagnetSummary);
  }

  return (
    <StickyGroupHeader
      variant="band"
      title={t('baseplate.sectionBase')}
      docsSection="baseplateBase"
      summary={summaryParts.length > 0 ? summaryParts.join(' · ') : undefined}
    >
      <PanelSection className="space-y-3">
        {allConnectorsLock !== undefined && (
          <FeatureToggle
            label={t('baseplate.connectors.label')}
            helpTarget={PLATE_CONTROL.connectors}
            badge={connectorsTip}
            checked={baseplateParams.connectorNubs === true}
            onChange={() => undefined}
            disabledReason={connectorLockReason(allConnectorsLock, t)}
          />
        )}
        {tiling !== null && allConnectorsLock === undefined && (
          <ConnectorPicker
            value={
              // Snap clip is stripped while stacking, so show it as None
              // (the effective state); the stored style returns on toggle-off.
              stackEnabled && baseplateParams.connectorStyle === 'snapClip'
                ? 'none'
                : baseplateParams.connectorNubs === true
                  ? (baseplateParams.connectorStyle ?? 'dovetail')
                  : 'none'
            }
            disabledOptions={connectorDisabledOptions}
            labelAddon={connectorsTip}
            onChange={(v: ConnectorChoice) => {
              if (v === 'none') {
                updateParams({ connectorNubs: false, connectorStyle: undefined });
                return;
              }
              // 'dovetail' is the default, stored as undefined.
              updateParams({
                connectorNubs: true,
                connectorStyle:
                  v === 'dovetailKey' || v === 'snapClip' || v === 'puzzle' ? v : undefined,
              });
            }}
            renderExpanded={(style) =>
              style === 'none' ? null : (
                <div className="space-y-3">
                  <SettingsRow
                    label={t('baseplate.connectorFit.label')}
                    info={t('baseplate.connectorFit.info')}
                    unit="mm"
                  >
                    <Stepper
                      size="sm"
                      value={baseplateParams.connectorFitOffset ?? 0}
                      onStep={(delta) => {
                        const next = snapConnectorFitOffset(
                          (baseplateParams.connectorFitOffset ?? 0) +
                            delta * CONNECTOR_FIT_OFFSET_STEP
                        );
                        updateParam('connectorFitOffset', next === 0 ? undefined : next);
                      }}
                      min={CONNECTOR_FIT_OFFSET_MIN}
                      max={CONNECTOR_FIT_OFFSET_MAX}
                      step={CONNECTOR_FIT_OFFSET_STEP}
                      displayValue={formatConnectorFitOffset(
                        baseplateParams.connectorFitOffset ?? 0
                      )}
                      aria-label={t('baseplate.connectorFit.label')}
                    />
                  </SettingsRow>
                  {(style === 'dovetail' || style === 'puzzle') &&
                    baseplateParams.preferIdenticalPieces !== true && (
                      <FeatureToggle
                        label={t('baseplate.dovetails.invert')}
                        checked={baseplateParams.invertDovetails === true}
                        onChange={() =>
                          updateParam(
                            'invertDovetails',
                            baseplateParams.invertDovetails === true ? undefined : true
                          )
                        }
                      />
                    )}
                  {/* Both-female styles only: an integral tongue on an exterior
                      edge would protrude past the drawer-facing wall (#2866).
                      Same predicate the geometry uses, so the gate can't drift. */}
                  {isSeatedConnectorStyle(style) && (
                    <FeatureToggle
                      label={t('baseplate.connectorSlotsAllEdges')}
                      info={t('baseplate.connectorSlotsAllEdgesDetail')}
                      checked={baseplateParams.connectorSlotsAllEdges === true}
                      onChange={() =>
                        updateParam(
                          'connectorSlotsAllEdges',
                          baseplateParams.connectorSlotsAllEdges === true ? undefined : true
                        )
                      }
                    />
                  )}
                  <FeatureToggle
                    label={t('baseplate.preferIdenticalPieces')}
                    checked={baseplateParams.preferIdenticalPieces === true}
                    onChange={() =>
                      updateParam(
                        'preferIdenticalPieces',
                        baseplateParams.preferIdenticalPieces === true ? undefined : true
                      )
                    }
                  />
                  <ConnectorSampleButton />
                  {nozzleSizeMm > NOZZLE_BASELINE && (
                    <p className="text-label leading-relaxed text-content-tertiary">
                      {t('baseplate.connectorNozzleNotice', { nozzle: nozzleSizeMm })}
                    </p>
                  )}
                </div>
              )
            }
          />
        )}
        {/* A floor the clip relied on can be taken away after the clip was
            chosen; the plate then prints with no clip pockets, so say so where
            the choice still shows as selected. */}
        {snapClipTooThin && (
          <p className="text-label leading-relaxed text-warning">
            {t('baseplate.connectors.snapClipTooThin')}
          </p>
        )}
        {seatedStyleHasNoRoom && (
          <p className="text-label leading-relaxed text-warning">
            {t('baseplate.connectors.noRoom')}
          </p>
        )}
        {slotGaps.length > 0 && (
          <p className="text-label leading-relaxed text-content-tertiary">
            {slotGaps === 'shape'
              ? t('baseplate.connectors.shapeNoSlots')
              : t('baseplate.connectors.marginNoSlots', {
                  sides: new Intl.ListFormat(locale, { type: 'conjunction' }).format(
                    slotGaps.map((side) => t(SIDE_LABEL[side]))
                  ),
                })}
          </p>
        )}
        {(!stackEnabled || mixedSizes) && (
          <div className="border-t border-stroke-subtle pt-3">
            <FeatureToggle
              label={t('baseplate.ecoPlate')}
              helpTarget={PLATE_CONTROL.eco}
              badge={<FeatureTip tip="ecoPlate" feature={t('baseplate.ecoPlate')} />}
              checked={baseplateParams.ecoPlate === true}
              onChange={() =>
                updateParam('ecoPlate', baseplateParams.ecoPlate === true ? undefined : true)
              }
            />
          </div>
        )}
        {!stackEnabled && (
          <>
            <div className="border-t border-stroke-subtle pt-3">
              <FeatureToggle
                label={t('baseplate.magnetHoles')}
                helpTarget={PLATE_CONTROL.magnets}
                badge={<FeatureTip tip="magnetHoles" feature={t('baseplate.magnetHoles')} />}
                checked={baseplateParams.magnetHoles}
                onChange={() => updateParam('magnetHoles', !baseplateParams.magnetHoles)}
                valueSummary={magnetSummary}
              >
                <MagnetFitFields
                  label={t('baseplate.magnetDiameter')}
                  hole={baseplateParams.magnetDiameter}
                  clearance={baseplateParams.magnetClearance}
                  limits={PLATE_MAGNET_HOLE_LIMITS}
                  crushRibs={baseplateParams.magnetCrushRibs === true}
                  onChange={(hole) => previewParams(plateMagnetPatch(hole))}
                  onCommit={finishBaseplateParamsDrag}
                />
                <SliderInput
                  label={t('baseplate.magnetDepth')}
                  value={baseplateParams.magnetDepth}
                  onChange={(v) => previewParam('magnetDepth', mm(v))}
                  onCommit={finishBaseplateParamsDrag}
                  min={0.5}
                  max={10}
                  step={0.1}
                  unit="mm"
                  info={t('baseplate.magnetDepthInfo')}
                />
                <FeatureToggle
                  label={t('baseplate.magnetCrushRibs')}
                  info={t('baseplate.magnetCrushRibsDetail')}
                  checked={baseplateParams.magnetCrushRibs === true}
                  onChange={() =>
                    updateParam(
                      'magnetCrushRibs',
                      baseplateParams.magnetCrushRibs === true ? undefined : true
                    )
                  }
                />
                <FeatureToggle
                  label={t('baseplate.magnetChamfer')}
                  info={t('baseplate.magnetChamferDetail')}
                  checked={baseplateParams.magnetChamfer === true}
                  disabledReason={chamferReason}
                  onChange={() =>
                    updateParam(
                      'magnetChamfer',
                      baseplateParams.magnetChamfer === true ? undefined : true
                    )
                  }
                />
                <FeatureToggle
                  label={t('baseplate.magnetPopOutHoles')}
                  badge={
                    <FeatureTip
                      tip="magnetPopOutHoles"
                      feature={t('baseplate.magnetPopOutHoles')}
                    />
                  }
                  checked={baseplateParams.magnetPopOutHoles === true}
                  onChange={() =>
                    updateParam(
                      'magnetPopOutHoles',
                      baseplateParams.magnetPopOutHoles === true ? undefined : true
                    )
                  }
                />
              </FeatureToggle>
            </div>
            <div className="border-t border-stroke-subtle pt-3">
              <FeatureToggle
                label={t('baseplate.solidFloor')}
                helpTarget={PLATE_CONTROL.floor}
                badge={<FeatureTip tip="solidFloor" feature={t('baseplate.solidFloor')} />}
                // Independent of magnets — the floor is added below the grid
                // (and below the magnet layer when present), keeping the
                // underside continuous. Thickness is customizable either way.
                checked={baseplateParams.solidFloor === true}
                onChange={() => updateParam('solidFloor', !baseplateParams.solidFloor)}
                primaryControls={
                  <SliderInput
                    label={t('baseplate.solidFloorThickness')}
                    value={baseplateParams.solidFloorThickness ?? SOLID_FLOOR_DEFAULT_MM}
                    onChange={(v) => previewParam('solidFloorThickness', mm(v))}
                    onCommit={finishBaseplateParamsDrag}
                    min={SOLID_FLOOR_MIN_MM}
                    max={SOLID_FLOOR_MAX_MM}
                    step={0.1}
                    unit="mm"
                    labelAddon={
                      <LabelInfo label={t('baseplate.solidFloorThickness')}>
                        {t('baseplate.solidFloorThicknessDetail')}
                      </LabelInfo>
                    }
                  />
                }
              />
            </div>
            <div className="border-t border-stroke-subtle pt-3">
              <FeatureToggle
                label={t('baseplate.screwHoles.label')}
                helpTarget={PLATE_CONTROL.screws}
                badge={
                  <FeatureTip
                    tip="screwHoles"
                    feature={t('baseplate.screwHoles.label')}
                    detail={t('baseplate.screwHolesDetail')}
                  />
                }
                checked={screwHolesOn}
                onChange={() => updateScrewHoles({ enabled: !screwHolesOn })}
                valueSummary={screwSummary}
              >
                <SliderInput
                  label={t('baseplate.screwHoles.diameter.label')}
                  value={screwDiameter}
                  onChange={(v) => previewScrewHoles({ diameter: mm(v) })}
                  onCommit={finishBaseplateParamsDrag}
                  min={SCREW_HOLE_MIN_DIAMETER_MM}
                  max={SCREW_HOLE_MAX_DIAMETER_MM}
                  step={0.1}
                  unit="mm"
                  labelAddon={
                    <LabelInfo label={t('baseplate.screwHoles.diameter.label')}>
                      {t('baseplate.screwHoles.diameterDetail')}
                    </LabelInfo>
                  }
                />
                <SettingsRow
                  label={t('baseplate.screwHoles.headStyle.label')}
                  info={t('baseplate.screwHoles.headStyle.info')}
                >
                  <SegmentedControl<ScrewHeadStyle>
                    aria-label={t('baseplate.screwHoles.headStyle.label')}
                    size="sm"
                    options={[
                      {
                        value: 'countersink',
                        label: t('baseplate.screwHoles.headStyle.countersink'),
                      },
                      {
                        value: 'counterbore',
                        label: t('baseplate.screwHoles.headStyle.counterbore'),
                      },
                    ]}
                    value={screwHeadStyle}
                    // Head width resets with the style: carrying a countersink
                    // width into a counterbore oversizes the pocket.
                    onChange={(style) =>
                      updateScrewHoles({
                        headStyle: style,
                        headDiameter: mm(defaultScrewHeadDiameter(style)),
                      })
                    }
                  />
                </SettingsRow>
                <SliderInput
                  label={t('baseplate.screwHoles.headDiameter.label')}
                  value={resolveScrewHeadDiameter(screwHeadStyle, screwHoles?.headDiameter)}
                  onChange={(v) => previewScrewHoles({ headDiameter: mm(v) })}
                  onCommit={finishBaseplateParamsDrag}
                  min={SCREW_HEAD_MIN_DIAMETER_MM}
                  max={SCREW_HEAD_MAX_DIAMETER_MM}
                  step={0.1}
                  unit="mm"
                  labelAddon={
                    <LabelInfo label={t('baseplate.screwHoles.headDiameter.label')}>
                      {t('baseplate.screwHoles.headDiameterDetail')}
                    </LabelInfo>
                  }
                />
                {screwHeadStyle === 'counterbore' && (
                  <SliderInput
                    label={t('baseplate.screwHoles.counterboreDepth.label')}
                    value={screwHoles?.counterboreDepth ?? SCREW_COUNTERBORE_DEFAULT_DEPTH_MM}
                    onChange={(v) => previewScrewHoles({ counterboreDepth: mm(v) })}
                    onCommit={finishBaseplateParamsDrag}
                    min={1}
                    max={SCREW_COUNTERBORE_MAX_DEPTH_MM}
                    step={0.1}
                    unit="mm"
                    labelAddon={
                      <LabelInfo label={t('baseplate.screwHoles.counterboreDepth.label')}>
                        {t('baseplate.screwHoles.counterboreDepthDetail')}
                      </LabelInfo>
                    }
                  />
                )}
                <SliderInput
                  label={t('baseplate.screwHoles.perPiece.label')}
                  value={screwsPerPiece}
                  onChange={(v) => previewScrewHoles({ screwsPerPiece: v })}
                  onCommit={finishBaseplateParamsDrag}
                  min={SCREWS_PER_PIECE_MIN}
                  max={SCREWS_PER_PIECE_MAX}
                  step={1}
                  labelAddon={
                    <LabelInfo label={t('baseplate.screwHoles.perPiece.label')}>
                      {t('baseplate.screwHoles.perPieceDetail')}
                    </LabelInfo>
                  }
                />
                <SliderInput
                  label={t('baseplate.screwHoles.edgeInset.label')}
                  value={screwHoles?.edgeInsetCells ?? SCREW_EDGE_INSET_CELLS_DEFAULT}
                  onChange={(v) => previewScrewHoles({ edgeInsetCells: v })}
                  onCommit={finishBaseplateParamsDrag}
                  min={SCREW_EDGE_INSET_CELLS_MIN}
                  max={SCREW_EDGE_INSET_CELLS_MAX}
                  step={1}
                  labelAddon={
                    <LabelInfo label={t('baseplate.screwHoles.edgeInset.label')}>
                      {t('baseplate.screwHoles.edgeInsetDetail')}
                    </LabelInfo>
                  }
                />
                <SettingsRow
                  label={t('baseplate.screwHoles.cellCorner.label')}
                  info={t('baseplate.screwHoles.cellCorner.info')}
                >
                  <SegmentedControl<ScrewCellCorner>
                    aria-label={t('baseplate.screwHoles.cellCorner.label')}
                    size="sm"
                    options={[
                      { value: 'outer', label: t('baseplate.screwHoles.cellCorner.outer') },
                      { value: 'inner', label: t('baseplate.screwHoles.cellCorner.inner') },
                    ]}
                    value={screwHoles?.cellCorner ?? 'outer'}
                    onChange={(cellCorner) => updateScrewHoles({ cellCorner })}
                  />
                </SettingsRow>
              </FeatureToggle>
            </div>
            <div className="border-t border-stroke-subtle pt-3">
              <FeatureToggle
                label={t('baseplate.mountMagnets.label')}
                helpTarget={PLATE_CONTROL.mountMagnets}
                badge={
                  <FeatureTip
                    tip="mountMagnets"
                    feature={t('baseplate.mountMagnets.label')}
                    detail={t('baseplate.mountMagnetsDetail')}
                  />
                }
                checked={mountMagnetsOn}
                onChange={() => updateMountMagnets({ enabled: !mountMagnetsOn })}
                valueSummary={mountMagnetSummary}
              >
                <MagnetFitFields
                  label={t('baseplate.mountMagnets.diameter.label')}
                  hole={mountMagnetDiameter}
                  clearance={mountMagnets?.clearance}
                  limits={MOUNT_MAGNET_HOLE_LIMITS}
                  crushRibs={mountMagnets?.crushRibs === true}
                  onChange={(hole) => previewMountMagnets(mountMagnetPatch(hole))}
                  onCommit={finishBaseplateParamsDrag}
                />
                <SliderInput
                  label={t('baseplate.mountMagnets.depth.label')}
                  value={mountMagnetDepth}
                  onChange={(v) => previewMountMagnets({ depth: mm(v) })}
                  onCommit={finishBaseplateParamsDrag}
                  min={MOUNT_MAGNET_MIN_DEPTH_MM}
                  max={MOUNT_MAGNET_MAX_DEPTH_MM}
                  step={0.1}
                  unit="mm"
                  info={t('baseplate.mountMagnets.depth.info')}
                />
                {mountMagnetsOverDepth && (
                  <p className="text-label leading-relaxed text-warning">
                    {mountMagnetMaxDepth > 0
                      ? t('baseplate.mountMagnets.tooDeep', {
                          diameter: mountMagnetDiameter,
                          max: mountMagnetMaxDepth,
                        })
                      : t('baseplate.mountMagnets.tooWide', { diameter: mountMagnetDiameter })}
                  </p>
                )}
                <FeatureToggle
                  label={t('baseplate.magnetChamfer')}
                  info={t('baseplate.magnetChamferDetail')}
                  checked={mountMagnets?.chamfer === true}
                  onChange={() =>
                    updateMountMagnets({
                      chamfer: mountMagnets?.chamfer === true ? undefined : true,
                    })
                  }
                />
                <FeatureToggle
                  label={t('baseplate.mountMagnets.crushRibs')}
                  info={t('baseplate.mountMagnets.crushRibsDetail')}
                  checked={mountMagnets?.crushRibs === true}
                  onChange={() =>
                    updateMountMagnets({
                      crushRibs: mountMagnets?.crushRibs === true ? undefined : true,
                    })
                  }
                />
                <SliderInput
                  label={t('baseplate.mountMagnets.perPiece.label')}
                  value={mountMagnetsPerPiece}
                  onChange={(v) => previewMountMagnets({ perPiece: v })}
                  onCommit={finishBaseplateParamsDrag}
                  min={MOUNT_MAGNETS_PER_PIECE_MIN}
                  max={MOUNT_MAGNETS_PER_PIECE_MAX}
                  step={1}
                  labelAddon={
                    <LabelInfo label={t('baseplate.mountMagnets.perPiece.label')}>
                      {t('baseplate.mountMagnets.perPieceDetail')}
                    </LabelInfo>
                  }
                />
              </FeatureToggle>
            </div>
          </>
        )}
        {/* Corner rounding is zeroed whenever an outline is active (the shape
            carries its own corners), so show the control only for an unshaped
            plate — including while stacking, where a radius shapes the
            stacked tiles. */}
        {!outlineActive && (
          <div
            className="border-t border-stroke-subtle pt-3"
            data-help-target={PLATE_CONTROL.cornerRadius}
          >
            <CornerRadiusControl
              cornerRadius={baseplateParams.cornerRadius}
              cornerRadii={baseplateParams.cornerRadii}
              // Geometric max (up to a pill shape), floored to the slider's 0.5
              // step. Radii beyond the plain rounding limit become a radius-cut
              // outline downstream, which trims or drops the sockets the arc
              // consumes.
              maxRadius={Math.max(
                0,
                Math.floor(maxCornerRadiusMm(totalWidthMm, totalDepthMm) * 2) / 2
              )}
              onUniformChange={(r) => {
                previewParams({ cornerRadius: mm(r), cornerRadii: undefined });
              }}
              onPerCornerChange={(radii) => {
                previewParam('cornerRadii', {
                  tl: mm(radii.tl),
                  tr: mm(radii.tr),
                  bl: mm(radii.bl),
                  br: mm(radii.br),
                });
              }}
              onChangeEnd={finishBaseplateParamsDrag}
            />
          </div>
        )}
      </PanelSection>
    </StickyGroupHeader>
  );
}
