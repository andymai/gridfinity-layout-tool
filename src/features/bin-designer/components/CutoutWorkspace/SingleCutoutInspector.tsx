/**
 * Single-selection body of the cutout inspector: the shape pill plus the
 * Transform / Shape / Fit / Array / Label sections. Rendered by InspectorContent
 * inside the docked InspectorDock; isolated here to keep files under the line cap.
 */

import type { Cutout, CutoutArrayConfig } from '@/features/bin-designer/types';
import { DEFAULT_GROUP_OP } from '@/features/bin-designer/types';
import {
  isCradle,
  LEAN_SHAPES,
  MAX_CUTOUT_LEAN_DEG,
  snapKnifeRotation,
} from '@/features/bin-designer/types';
import { useDesignerStore } from '@/features/bin-designer/store';
import { useTranslation } from '@/i18n';
import { clampRotationToBounds } from '../panel/CutoutsSection/geometry';
import { resizeAroundCenter } from '../panel/CutoutsSection/cutoutHelpers';
import { cutoutDepthShortfall } from '../panel/CutoutsSection/cutoutDepthShortfall';
import { CutoutScoopControls } from './CutoutScoopControls';
import { CutoutCradleControls } from './CutoutCradleControls';
import { FingerAccessControls } from './FingerAccessControls';
import { CutoutSplitControls, type SplitTool } from './CutoutSplitControls';
import { CutoutPointControls, type PointTool } from './CutoutPointControls';
import { fingerBottom } from '@/shared/utils/fingerAccess';
import { CutoutDepthControl } from '../panel/CutoutsSection/CutoutDepthControl';
import { isThroughCut } from '@/shared/utils/cutoutDepth';
import { useCutSize } from './useCutSize';
import { CutoutShapeControls } from '../panel/CutoutsSection/CutoutShapeControls';
import { CutoutSpacingChoice } from '../panel/CutoutsSection/CutoutSpacingChoice';
import { CutoutFitControls } from '../panel/CutoutsSection/CutoutFitControls';
import { CutoutShapeBadge } from '../panel/CutoutsSection/CutoutShapeBadge';
import {
  hasFitControls,
  hasKnifeControls,
  formatFitSummary,
  repeatBlockedReason,
} from '../panel/CutoutsSection/cutoutSectionVisibility';
import type { FitCue } from '../panel/CutoutsSection/cutoutSectionVisibility';
import { CutoutArrayControls } from '../panel/CutoutsSection/CutoutArrayControls';
import { CutoutColorControls } from './CutoutColorControls';
import { CutoutKnifeControls } from './CutoutKnifeControls';
import { CutoutOpenSidesControls } from './CutoutOpenSidesControls';
import { CutoutEngraveLabelControls } from './CutoutEngraveLabelControls';
import { CutoutOutlineSection } from '../OutlineCleanup/CutoutOutlineSection';
import { arrayInstanceCount } from '@/shared/utils/cutoutArray';
import { Collapsible, SliderInput, NumberField } from '@/design-system';
import { LabelInfo } from '@/shared/components/InfoDot';
import { FeatureTip } from '../FeatureTip';
import { getEffective } from './effectiveField';

/**
 * Compact at-a-glance array summary, e.g. `6×3 · 18` (grid) or `⟳ 8` (radial).
 * Numbers + symbols only, so it reads identically across locales.
 */
function formatArraySummary(config: CutoutArrayConfig): string {
  const count = arrayInstanceCount(config);
  if (config.mode === 'radial') return `⟳ ${count}`;
  return `${config.cols}×${config.rows} · ${count}`;
}

interface SingleCutoutInspectorProps {
  readonly cutout: Cutout;
  readonly preview: ReadonlyMap<string, Partial<Cutout>>;
  readonly binWidth: number;
  readonly binDepth: number;
  readonly maxCutDepth: number;
  /**
   * The host cuts clean through, so `cutDepth` and the scoop fillets are inert on
   * a lid's plate: there is no floor for a pocket to stop at or a fillet to curve
   * against. Hidden rather than disabled, because a disabled stepper still shows a
   * number the geometry does not use.
   */
  readonly throughOnly?: boolean;
  /**
   * The shape stands on the floor: `cutDepth` is its height, the floor round is
   * its top round and the entry edge is its root flare. Clearance, lean and the
   * pocket-only sections do not apply.
   */
  readonly raised?: boolean;
  readonly onUpdate: (id: string, updates: Partial<Cutout>) => void;
  readonly onFitCue?: (cue: FitCue) => void;
  readonly onFlattenArray?: (id: string) => void;
  /** Places a finger cut beside the pocket with this id. */
  readonly onAddFingerAccess?: (id: string) => void;
  /** Absent where pockets cannot be split, as on a lid. */
  readonly splitTool?: SplitTool;
  readonly pointTool?: PointTool;
  readonly disabled: boolean;
}

export function SingleCutoutInspector({
  cutout,
  preview,
  binWidth,
  binDepth,
  maxCutDepth,
  throughOnly = false,
  raised = false,
  onUpdate,
  onFitCue,
  onFlattenArray,
  onAddFingerAccess,
  splitTool,
  pointTool,
  disabled,
}: SingleCutoutInspectorProps) {
  const t = useTranslation();
  const ungroupCutouts = useDesignerStore((s) => s.ungroupCutouts);
  const setCutoutArray = useDesignerStore((s) => s.setCutoutArray);
  // A through cut has no floor, so the generator drops its floor fillet.
  const throughCut = useDesignerStore((s) => isThroughCut(cutout, s.params));
  // maxCutDepth is the remaining fill on a bin host; a through-cut host has no
  // depth to fall short of.
  // The fields display preview-merged values, so anything computed FROM them
  // has to read the same box — a center taken from the stored x/width while an
  // override is live would re-anchor on a position the user cannot see.
  const live = { ...cutout, ...preview.get(cutout.id) };
  const cutSize = useCutSize(cutout, preview.get(cutout.id));
  const depthShortfall =
    throughOnly || throughCut || raised
      ? null
      : cutoutDepthShortfall(live, binWidth, binDepth, maxCutDepth);
  // A cradle's arc is its floor: no corner radius, lean or scoop applies. A
  // raised shape builds without a cradle or a finger, so neither flag counts.
  const cradle = !raised && isCradle(cutout);
  const curvedFinger = !raised && fingerBottom(cutout) === 'curved';
  // The generator rounds only a union group's top, so a subtract or intersect
  // member would show a radius that builds nothing.
  const squareTop =
    raised && cutout.groupId !== null && (cutout.groupOp ?? DEFAULT_GROUP_OP) !== 'union';
  return (
    <>
      <div className="-mx-4 border-b border-stroke-subtle px-4 py-3">
        <CutoutShapeBadge cutout={cutout} />
      </div>
      <div className="-mx-4 border-b border-stroke-subtle px-4 pt-2 pb-3">
        <Collapsible title={t('binDesigner.cutouts.section.transform')} size="sm">
          <div className="grid grid-cols-2 gap-1">
            {/* softMax for the same reason W/H carry it: a shape bigger than
                the board leaves no valid offset, and a hard ceiling then pins
                the axis at 0 — so the shape that most needs positioning is the
                one that cannot be moved (#4122). The off-board banner is what
                resolves the state, by growing the bin. */}
            <NumberField
              label="X"
              value={getEffective(cutout, preview, 'x')}
              onChange={(x) => onUpdate(cutout.id, { x })}
              min={0}
              max={Math.max(0, binWidth - cutout.width)}
              softMax
              step={0.5}
              unit="mm"
              disabled={disabled}
            />
            <NumberField
              label="Y"
              value={getEffective(cutout, preview, 'y')}
              onChange={(y) => onUpdate(cutout.id, { y })}
              min={0}
              max={Math.max(0, binDepth - cutout.depth)}
              softMax
              step={0.5}
              unit="mm"
              disabled={disabled}
            />
            {/* softMax: W/H hold a measured dimension, so a typed value past the
                board is kept and the off-board banner offers to grow the bin
                (#3061) — truncating it silently shipped wrong-sized pockets.
                Anchored on the center, matching every other size control here
                (polygon across-flats, circle diameter, knife presets): a typed
                size is a measurement of the thing going in the pocket, not an
                instruction to move it. Handle drags stay edge-anchored — that
                edge is what the cursor is holding. */}
            <NumberField
              label="W"
              value={getEffective(cutout, preview, 'width')}
              onChange={(width) => onUpdate(cutout.id, resizeAroundCenter(live, { width }))}
              min={2}
              max={binWidth}
              softMax
              step={0.5}
              unit="mm"
              disabled={
                disabled ||
                cutout.shape === 'mesh' ||
                cutout.shape === 'text' ||
                cutout.shape === 'knifeSlot'
              }
            />
            <NumberField
              label="H"
              value={getEffective(cutout, preview, 'depth')}
              onChange={(depth) => onUpdate(cutout.id, resizeAroundCenter(live, { depth }))}
              min={2}
              max={binDepth}
              softMax
              step={0.5}
              unit="mm"
              disabled={
                disabled ||
                cutout.shape === 'mesh' ||
                cutout.shape === 'text' ||
                cutout.shape === 'knifeSlot'
              }
            />
            <NumberField
              label={t('binDesigner.cutouts.rotation')}
              value={getEffective(cutout, preview, 'rotation')}
              onChange={(rotation) => {
                // A knife slot only works wall-aligned, so its angle snaps to a
                // quarter turn and skips the fit clamp — a blade too long to lie
                // across the bin lands off the board (where the grow banner takes
                // it) rather than being bent to a broken off-axis angle.
                if (cutout.shape === 'knifeSlot') {
                  onUpdate(cutout.id, { rotation: snapKnifeRotation(rotation) });
                  return;
                }
                const clamped = clampRotationToBounds(cutout, rotation, binWidth, binDepth);
                onUpdate(cutout.id, { rotation: clamped });
              }}
              min={0}
              max={359}
              step={cutout.shape === 'knifeSlot' ? 90 : 1}
              unit="°"
              disabled={disabled}
            />
            {/* A text element has no cavity, so neither the depth field nor
                the through-cut hint applies to it. */}
            {cutout.shape !== 'text' &&
              (throughOnly ? (
                <p className="text-xs text-content-tertiary">
                  {t('binDesigner.cutouts.throughDepthHint', {
                    depth: maxCutDepth.toFixed(1),
                  })}
                </p>
              ) : raised ? (
                <SliderInput
                  label={t('binDesigner.raisedShapes.height')}
                  value={Math.min(live.cutDepth, maxCutDepth)}
                  onChange={(cutDepth) => onUpdate(cutout.id, { cutDepth })}
                  min={0.5}
                  max={Math.max(0.5, maxCutDepth)}
                  step={0.5}
                  unit="mm"
                  disabled={disabled}
                  labelAddon={
                    <LabelInfo label={t('binDesigner.raisedShapes.height')}>
                      {t('binDesigner.raisedShapes.heightInfo')}
                    </LabelInfo>
                  }
                />
              ) : (
                <CutoutDepthControl
                  withTip
                  cutouts={[live]}
                  maxCutDepth={maxCutDepth}
                  onUpdate={(updates) => {
                    const patch = updates.get(cutout.id);
                    if (patch) onUpdate(cutout.id, patch);
                  }}
                  disabled={disabled}
                />
              ))}
            {depthShortfall && (
              <p role="alert" className="pt-0.5 text-label leading-snug text-warning">
                {t('binDesigner.cutouts.depthShortfall', {
                  achievable: depthShortfall.achievable.toFixed(1),
                  requested: depthShortfall.requested.toFixed(1),
                })}
                <span className="ml-1 inline-flex align-middle">
                  <LabelInfo label={t('binDesigner.cutouts.cutDepth')}>
                    {t('binDesigner.cutouts.depthShortfallDetail')}
                  </LabelInfo>
                </span>
              </p>
            )}
          </div>
        </Collapsible>
      </div>

      {/* A text element's shape IS its caption — sizing lives in the Label
          section, so an empty Shape section would only puzzle. */}
      {cutout.shape !== 'text' && (
        <div className="-mx-4 border-b border-stroke-subtle px-4 pt-2 pb-3">
          <Collapsible title={t('binDesigner.cutouts.section.shape')} size="sm">
            <div className="space-y-1.5">
              {cutout.shape === 'rectangle' && !cradle && (
                <SliderInput
                  label={t('binDesigner.cutouts.cornerRadius')}
                  value={cutout.cornerRadius}
                  onChange={(cornerRadius) => onUpdate(cutout.id, { cornerRadius })}
                  min={0}
                  max={Math.min(cutout.width, cutout.depth) / 2}
                  step={0.5}
                  unit="mm"
                  disabled={disabled}
                />
              )}
              <CutoutShapeControls
                cutout={cutout}
                maxWidth={binWidth}
                maxDepth={binDepth}
                onUpdate={(patch) => onUpdate(cutout.id, patch)}
                disabled={disabled}
              />
              {/* A lid's plate cuts clean through, so it has no floor to curve. */}
              {!throughOnly && !raised && (
                <CutoutCradleControls
                  cutout={live}
                  maxCutDepth={maxCutDepth}
                  onUpdate={(patch) => onUpdate(cutout.id, patch)}
                  disabled={disabled}
                />
              )}
              {LEAN_SHAPES.includes(cutout.shape) && !throughOnly && !raised && !cradle && (
                <SliderInput
                  label={t('binDesigner.cutouts.lean')}
                  value={cutout.leanDeg ?? 0}
                  onChange={(leanDeg) =>
                    onUpdate(cutout.id, { leanDeg: leanDeg === 0 ? undefined : leanDeg })
                  }
                  min={-MAX_CUTOUT_LEAN_DEG}
                  max={MAX_CUTOUT_LEAN_DEG}
                  step={1}
                  unit="°"
                  disabled={disabled}
                  labelAddon={
                    <FeatureTip
                      tip="cutoutLean"
                      feature={t('binDesigner.cutouts.lean')}
                      detail={t('binDesigner.cutouts.leanDetail')}
                    />
                  }
                />
              )}
              {cutout.shape !== 'mesh' &&
                !throughOnly &&
                (raised || !throughCut) &&
                !squareTop &&
                !cradle &&
                !curvedFinger && (
                  <CutoutScoopControls
                    key={cutout.id}
                    cutout={cutout}
                    preview={preview.get(cutout.id)}
                    disabled={disabled}
                    onUpdate={(patch) => onUpdate(cutout.id, patch)}
                    radiusLabel={raised ? t('binDesigner.raisedShapes.topRound') : undefined}
                  />
                )}
              {!throughOnly && !raised && (
                <FingerAccessControls
                  cutout={cutout}
                  onUpdate={(patch) => onUpdate(cutout.id, patch)}
                  onAdd={onAddFingerAccess ? () => onAddFingerAccess(cutout.id) : undefined}
                  disabled={disabled}
                />
              )}
              {splitTool && (
                <CutoutSplitControls
                  cutout={live}
                  maxCutDepth={maxCutDepth}
                  drawing={splitTool.drawingId === cutout.id}
                  onDraw={() => splitTool.onDraw(cutout.id)}
                  onChange={(split) => splitTool.onChange(cutout.id, split)}
                  disabled={disabled}
                />
              )}
              {/* A lid's plate cuts clean through, so it has no wall to open. */}
              {!throughOnly && !raised && (
                <CutoutOpenSidesControls
                  cutout={cutout}
                  disabled={disabled}
                  onUpdate={(patch) => onUpdate(cutout.id, patch)}
                />
              )}
            </div>
          </Collapsible>
        </div>
      )}

      {cutout.shape === 'path' && (
        <div className="-mx-4 space-y-2 border-b border-stroke-subtle px-4 pt-2 pb-3">
          {pointTool && (
            <CutoutPointControls cutoutId={cutout.id} tool={pointTool} disabled={disabled} />
          )}
          <CutoutOutlineSection
            key={cutout.id}
            cutout={cutout}
            disabled={disabled}
            onUpdate={onUpdate}
          />
        </div>
      )}

      {/* Directly under Shape: for a knife slot these measurements ARE the
          shape — width, thickness and depth are all derived from them. */}
      {hasKnifeControls(cutout) && (
        <div className="-mx-4 border-b border-stroke-subtle px-4 pt-2 pb-3">
          <Collapsible title={t('binDesigner.cutouts.section.knife')} size="sm">
            <CutoutKnifeControls
              key={cutout.id}
              cutout={cutout}
              binWidth={binWidth}
              binDepth={binDepth}
              throughOnly={throughOnly}
              disabled={disabled}
              onUpdate={(patch) => onUpdate(cutout.id, patch)}
            />
          </Collapsible>
        </div>
      )}

      {/* Above Color and Fit: repeating a shape is a placement decision, so it
          belongs next to the two sections used while placing one. */}
      <div className="-mx-4 border-b border-stroke-subtle px-4 pt-2 pb-3">
        <Collapsible
          title={t('binDesigner.cutouts.section.repeat')}
          size="sm"
          summary={
            cutout.array ? formatArraySummary(cutout.array) : t('binDesigner.cutouts.repeat.empty')
          }
        >
          <CutoutArrayControls
            box={live}
            array={cutout.array}
            binWidth={binWidth}
            binDepth={binDepth}
            onChange={(config) => setCutoutArray(cutout.id, config)}
            onFlatten={() => onFlattenArray?.(cutout.id)}
            disabled={disabled}
            blockedReason={repeatBlockedReason(cutout)}
            onUngroup={() => ungroupCutouts([cutout.id])}
          />
        </Collapsible>
      </div>

      {/* Colour is bin-only and cavity-only. `applyLidCutouts` tags every hole
          with the flat `FeatureTag.CUTOUT` rather than a per-cutout colour tag,
          so on a lid the swatch would silently switch the design into
          multi-colour mode for a zone nothing paints; a text element has no
          cavity to paint at all (its glyphs are the design-wide TEXT zone). */}
      {!throughOnly && !raised && cutout.shape !== 'text' && (
        <div className="-mx-4 border-b border-stroke-subtle px-4 pt-2 pb-3">
          <Collapsible title={t('binDesigner.cutouts.section.color')} size="sm">
            <CutoutColorControls key={cutout.id} cutouts={[cutout]} disabled={disabled} />
          </Collapsible>
        </div>
      )}

      {hasFitControls(cutout) && (
        <div className="-mx-4 border-b border-stroke-subtle px-4 pt-2 pb-3">
          <Collapsible
            title={t(
              raised ? 'binDesigner.raisedShapes.section.root' : 'binDesigner.cutouts.section.fit'
            )}
            size="sm"
            summary={formatFitSummary(raised ? { ...cutout, clearance: 0 } : cutout, {
              clearance: t('binDesigner.cutouts.clearance'),
              chamfer: t(
                raised ? 'binDesigner.raisedShapes.rootFlare' : 'binDesigner.cutouts.chamfer'
              ),
              none: t('binDesigner.cutouts.fitNone'),
            })}
          >
            <CutoutFitControls
              cutout={cutout}
              raised={raised}
              cutSize={throughOnly || raised ? null : cutSize}
              onUpdate={(patch) => onUpdate(cutout.id, patch)}
              onCueChange={onFitCue}
              disabled={disabled}
            />
          </Collapsible>
        </div>
      )}

      {/* Lid holes are not held apart: the rule measures a bin's surface. */}
      {!throughOnly && !raised && cutout.shape !== 'text' && (
        <div className="-mx-4 border-b border-stroke-subtle px-4 pt-2 pb-3">
          <Collapsible title={t('binDesigner.cutouts.section.spacing')} size="sm">
            <CutoutSpacingChoice
              cutout={cutout}
              onUpdate={(patch) => onUpdate(cutout.id, patch)}
              disabled={disabled}
            />
          </Collapsible>
        </div>
      )}

      {/* Ordinary cutouts have no label path on a lid (`applyLidCutouts` cuts
          holes only), but a text element IS its label — the lid pipeline
          engraves it — so the section stays for text on either host. */}
      {(!throughOnly || cutout.shape === 'text') && !raised && (
        <div className="-mx-4 border-b border-stroke-subtle px-4 pt-2 pb-3">
          <Collapsible title={t('binDesigner.cutouts.section.label')} size="sm">
            <CutoutEngraveLabelControls
              key={`${cutout.id}-text`}
              cutout={cutout}
              binWidth={binWidth}
              binDepth={binDepth}
              disabled={disabled}
              surface={throughOnly ? 'lid' : 'body'}
              onUpdate={(patch) => onUpdate(cutout.id, patch)}
            />
          </Collapsible>
        </div>
      )}
    </>
  );
}
