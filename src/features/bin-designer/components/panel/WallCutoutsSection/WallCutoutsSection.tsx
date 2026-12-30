/**
 * Wall cutouts section: U-shaped notches from the top of bin walls.
 *
 * Controls: master toggle, shape picker, spatial side selector, linked/independent
 * mode, span/height steppers with %/mm toggle, collapsible position controls
 * (alignment + offset). Shares its selectors, steppers, and disclosure with the
 * handle section via panel/shared so the two panels read identically.
 */

import { useId, type ReactNode } from 'react';
import { useTranslation } from '@/i18n';
import { MoreDisclosure } from '@/shared/components/MoreDisclosure';
import { Button } from '@/design-system';
import { FeatureToggle } from '../FeatureToggle';
import { FeatureTip } from '../../FeatureTip';
import { Hint, ShapePicker, SideSelector, StepperField, LinkIcon, type SideState } from '../shared';
import { wallCutoutTarget } from '@/features/bin-designer/search/controlAvailability';
import { useWallCutoutsSection } from './useWallCutoutsSection';
import { MAX_CUTOUT_CORNER_RADIUS, cutoutHasBottomCorner } from '@/shared/utils/wallCutoutPosition';
import type {
  BinParams,
  WallSide,
  WallCutout,
  WallCutoutShape,
  LabelTabAlignment,
} from '@/features/bin-designer/types';

const SIDE_ORDER: readonly Exclude<WallSide, 'interior'>[] = ['left', 'right', 'front', 'back'];
const ALIGNMENT_OPTIONS: readonly LabelTabAlignment[] = ['left', 'center', 'right'];
const OFFSET_STEP = 1;

const SHAPE_OPTIONS: readonly { value: WallCutoutShape; labelKey: string }[] = [
  { value: 'u-shape', labelKey: 'binDesigner.wallCutouts.shape.uShape' },
  { value: 'scoop', labelKey: 'binDesigner.wallCutouts.shape.scoop' },
  { value: 'funnel', labelKey: 'binDesigner.wallCutouts.shape.funnel' },
];

/** Whether a cutout has non-default positioning (worth auto-expanding to show). */
function hasCustomPosition(cfg: WallCutout): boolean {
  return cfg.alignment !== 'center' || cfg.offset !== 0;
}

/**
 * A cutout's corner radii for display: null at both levels means the built-in
 * rule, which is a square shoulder and the automatic bottom fillet.
 */
function displayCorners(
  walls: BinParams['walls'],
  cfg: WallCutout
): { top: number; bottom: number | null } {
  return {
    top: cfg.cornerRadiusTop ?? walls.cornerRadiusTop ?? 0,
    bottom: cfg.cornerRadiusBottom ?? walls.cornerRadiusBottom ?? null,
  };
}

/**
 * Stepper fields share a row while they fit and wrap onto their own line when
 * they do not. Each field is shrinkable (`min-w-0`), so it needs a group with
 * an automatic minimum width around it: that minimum is what makes a narrow row
 * wrap instead of pushing the stepper out of its cell.
 */
interface RowProps {
  children: ReactNode;
}

function WrapRow({ children }: RowProps) {
  return <div className="flex flex-wrap items-end gap-2">{children}</div>;
}

function FieldGroup({ children, first = false }: RowProps & { first?: boolean }) {
  return (
    <div className="flex flex-1 items-end gap-2" data-help-focus={first ? '' : undefined}>
      {children}
    </div>
  );
}

/** Where Edit leads for the cutout of one wall. The keyboard stays on it where there is no size. */
function CutoutTarget({ side, children }: RowProps & { side: WallSide | 'linked' }) {
  return (
    <div data-help-target={wallCutoutTarget(side)} tabIndex={-1} className="space-y-2 outline-none">
      {children}
    </div>
  );
}

/** Top round-over + bottom fillet, behind a disclosure. Auto-expands when set. */
function CornersDisclosure({
  side,
  walls,
  cfg,
  handlers,
  t,
  step,
  seed,
}: {
  side: WallSide;
  walls: BinParams['walls'];
  cfg: WallCutout;
  handlers: ReturnType<typeof useWallCutoutsSection>['handlers'];
  t: (key: string) => string;
  step: number;
  seed: number;
}) {
  const { top, bottom } = displayCorners(walls, cfg);
  const isAuto = bottom === null;
  const hasBottomCorner = cutoutHasBottomCorner(walls.shape);
  const autoLabel = t('binDesigner.wallCutouts.cornerAuto');
  const topText = top > 0 ? `${top}mm` : t('binDesigner.wallCutouts.cornerSquare');
  const bottomText = isAuto ? autoLabel : `${bottom}mm`;
  const summary = hasBottomCorner ? `${topText} / ${bottomText}` : topText;

  return (
    <MoreDisclosure
      label={`${t('binDesigner.wallCutouts.corners')}:`}
      summary={summary}
      nonDefault={top > 0 || (hasBottomCorner && !isAuto)}
    >
      <WrapRow>
        <FieldGroup>
          <StepperField
            label={t('binDesigner.wallCutouts.cornerTop')}
            unit="mm"
            value={top}
            onChange={(v) => handlers.setSideCornerTop(side, v)}
            onStep={(delta) => handlers.setSideCornerTop(side, top + delta * step)}
            min={0}
            max={MAX_CUTOUT_CORNER_RADIUS}
            step={step}
            size="md"
            aria-label={t('binDesigner.wallCutouts.cornerTopAria')}
            commitMode="deferred"
          />
        </FieldGroup>

        {hasBottomCorner && (
          <FieldGroup>
            <StepperField
              label={t('binDesigner.wallCutouts.cornerBottom')}
              unit="mm"
              value={bottom ?? seed}
              // Auto is a real state, not a zero: the fillet is still there, sized
              // from the cut's span. Stepping off it seeds a predictable value
              // rather than a number the panel cannot measure.
              displayValue={isAuto ? autoLabel : undefined}
              onChange={isAuto ? undefined : (v) => handlers.setSideCornerBottom(side, v)}
              onStep={(delta) =>
                handlers.setSideCornerBottom(side, isAuto ? seed : bottom + delta * step)
              }
              min={0}
              max={MAX_CUTOUT_CORNER_RADIUS}
              step={step}
              size="md"
              aria-label={t('binDesigner.wallCutouts.cornerBottomAria')}
              commitMode="deferred"
            />

            <Button
              type="button"
              variant="secondary"
              onClick={() => handlers.setSideCornerBottom(side, isAuto ? seed : null)}
              aria-pressed={isAuto}
              className={`shrink-0 rounded-md border border-stroke-subtle px-1.5 py-1 text-xs font-medium transition-colors ${
                isAuto
                  ? 'bg-accent/10 text-accent hover:bg-accent/10'
                  : 'bg-surface-elevated text-content-secondary hover:bg-surface-hover'
              }`}
            >
              {autoLabel}
            </Button>
          </FieldGroup>
        )}
      </WrapRow>
    </MoreDisclosure>
  );
}

/** Seed value (mm) a stepper lands on when the user switches it out of %. */
const MM_SEED = 30;
/** Ceiling for either absolute dimension, in mm. Both clamp to the wall anyway. */
const MM_MAX = 500;

/**
 * Switches one dimension between % of the wall and absolute mm.
 *
 * `label` names the dimension: the two toggles sit side by side reading only
 * "%" or "mm", so without it the accessible names are identical and nothing
 * says which one is the height's.
 */
function UnitToggle({
  isMm,
  label,
  onClick,
}: {
  isMm: boolean;
  label: string;
  onClick: () => void;
}) {
  return (
    <Button
      type="button"
      variant="secondary"
      onClick={onClick}
      aria-label={label}
      aria-pressed={isMm}
      className="shrink-0 rounded-md border border-stroke-subtle bg-surface-elevated px-1.5 py-1 text-xs font-medium text-content-secondary transition-colors hover:bg-surface-hover"
    >
      {isMm ? 'mm' : '%'}
    </Button>
  );
}

/** Span + height steppers, each with its own %/mm unit toggle. */
function SizeControls({
  side,
  cfg,
  handlers,
  spanLabel,
  heightLabel,
  step,
}: {
  side: WallSide;
  cfg: WallCutout;
  handlers: ReturnType<typeof useWallCutoutsSection>['handlers'];
  spanLabel: string;
  heightLabel: string;
  step: number;
}) {
  const t = useTranslation();
  const widthMm = cfg.widthMm ?? 1;
  const isSpanMm = cfg.widthMm !== null;
  // Absent and null both mean "use the percentage" — a design saved before the
  // control existed carries neither.
  const storedDepthMm = cfg.depthMm ?? null;
  const depthMm = storedDepthMm ?? 1;
  const isHeightMm = storedDepthMm !== null;

  return (
    <WrapRow>
      <FieldGroup first>
        {isSpanMm ? (
          <StepperField
            label={spanLabel}
            unit="mm"
            value={widthMm}
            onChange={(v) => handlers.setSideWidthMm(side, Math.max(1, v))}
            onStep={(delta) => handlers.setSideWidthMm(side, Math.max(1, widthMm + delta))}
            min={1}
            max={MM_MAX}
            step={1}
            size="md"
            aria-label={t('binDesigner.wallCutouts.spanMmAria')}
            commitMode="deferred"
          />
        ) : (
          <StepperField
            label={spanLabel}
            unit="%"
            value={cfg.width}
            onChange={(v) => handlers.setSideWidth(side, v)}
            onStep={(delta) =>
              handlers.setSideWidth(side, Math.max(0, Math.min(100, cfg.width + delta * step)))
            }
            min={0}
            max={100}
            step={step}
            size="md"
            aria-label={t('binDesigner.wallCutouts.spanPercentAria')}
            commitMode="deferred"
          />
        )}

        <UnitToggle
          isMm={isSpanMm}
          label={t('binDesigner.wallCutouts.spanUnitAria')}
          onClick={() => handlers.setSideWidthMm(side, isSpanMm ? null : MM_SEED)}
        />
      </FieldGroup>

      <FieldGroup>
        {isHeightMm ? (
          <StepperField
            label={heightLabel}
            unit="mm"
            value={depthMm}
            onChange={(v) => handlers.setSideDepthMm(side, Math.max(1, v))}
            onStep={(delta) => handlers.setSideDepthMm(side, Math.max(1, depthMm + delta))}
            min={1}
            max={MM_MAX}
            step={1}
            size="md"
            aria-label={t('binDesigner.wallCutouts.heightMmAria')}
            commitMode="deferred"
          />
        ) : (
          <StepperField
            label={heightLabel}
            unit="%"
            value={cfg.depth}
            onChange={(v) => handlers.setSideDepth(side, v)}
            onStep={(delta) =>
              handlers.setSideDepth(side, Math.max(0, Math.min(100, cfg.depth + delta * step)))
            }
            min={0}
            max={100}
            step={step}
            size="md"
            aria-label={t('binDesigner.wallCutouts.heightPercentAria')}
            commitMode="deferred"
          />
        )}

        <UnitToggle
          isMm={isHeightMm}
          label={t('binDesigner.wallCutouts.heightUnitAria')}
          onClick={() => handlers.setSideDepthMm(side, isHeightMm ? null : MM_SEED)}
        />
      </FieldGroup>
    </WrapRow>
  );
}

interface OpenSideButtonProps {
  open?: boolean;
  onClick?: () => void;
  sideLabelId?: string;
  reasonId?: string;
}

function OpenSideButton({ open = false, onClick, sideLabelId, reasonId }: OpenSideButtonProps) {
  const t = useTranslation();
  const id = useId();
  return (
    <Button
      id={id}
      type="button"
      variant="secondary"
      onClick={onClick}
      disabled={reasonId !== undefined}
      aria-describedby={reasonId}
      aria-pressed={open}
      aria-labelledby={sideLabelId ? `${id} ${sideLabelId}` : undefined}
      className={`rounded-md border border-stroke-subtle px-2 py-1 text-xs font-medium transition-colors ${
        open
          ? 'bg-accent/10 text-accent hover:bg-accent/10'
          : 'bg-surface-elevated text-content-secondary hover:bg-surface-hover'
      }`}
    >
      {t('binDesigner.wallCutouts.openSide')}
    </Button>
  );
}

function LockedOpenSide({ reason }: { reason: string }) {
  const reasonId = useId();
  return (
    <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
      <OpenSideButton reasonId={reasonId} />
      <p id={reasonId} className="text-label text-content-tertiary">
        {reason}
      </p>
    </div>
  );
}

/** Collapsible alignment + offset controls. Auto-expands when non-default. */
function PositionDisclosure({
  side,
  cfg,
  handlers,
  t,
}: {
  side: WallSide;
  cfg: WallCutout;
  handlers: ReturnType<typeof useWallCutoutsSection>['handlers'];
  t: (key: string) => string;
}) {
  const isCustom = hasCustomPosition(cfg);
  const alignmentLabel = t(`binDesigner.alignment.${cfg.alignment}`);
  const summary = isCustom
    ? `${alignmentLabel}${cfg.offset !== 0 ? ` ${cfg.offset > 0 ? '+' : ''}${cfg.offset}mm` : ''}`
    : alignmentLabel;

  return (
    <MoreDisclosure
      label={`${t('binDesigner.wallCutouts.position')}:`}
      summary={summary}
      nonDefault={isCustom}
    >
      <ShapePicker
        options={ALIGNMENT_OPTIONS.map((value) => ({
          value,
          label: t(`binDesigner.alignment.${value}`),
        }))}
        value={cfg.alignment}
        onChange={(value) => handlers.setSideAlignment(side, value)}
        ariaLabel={t('binDesigner.wallCutouts.position')}
      />

      {(cfg.alignment !== 'center' || cfg.offset !== 0) && (
        <div className="flex">
          <StepperField
            label={t('binDesigner.wallCutouts.offset')}
            unit="mm"
            value={cfg.offset}
            onChange={(v) => handlers.setSideOffset(side, v)}
            onStep={(delta) => handlers.setSideOffset(side, cfg.offset + delta * OFFSET_STEP)}
            min={-50}
            max={50}
            step={OFFSET_STEP}
            size="md"
            aria-label={t('binDesigner.wallCutouts.offsetMmAria')}
            commitMode="deferred"
          />
        </div>
      )}
    </MoreDisclosure>
  );
}

export function WallCutoutsSection() {
  const { state, handlers, meta, t, STEP, CORNER_STEP, CORNER_SEED } = useWallCutoutsSection();
  const {
    walls,
    activeSides,
    openSides,
    openSideReason,
    linked,
    blocksLid,
    showDensityHint,
    interiorFollowsPaths,
    showOpenCornerHint,
  } = state;

  const sideLabelIdPrefix = useId();
  const sharedSide = activeSides.length > 0 ? activeSides[0] : undefined;

  const sideStates: SideState[] = SIDE_ORDER.map((side) => ({
    side,
    label: t(`binDesigner.wallCutouts.${side}`),
    active: walls[side].enabled,
  }));

  return (
    <FeatureToggle
      label={t('binDesigner.wallCutouts')}
      checked={walls.enabled}
      onChange={handlers.toggleEnabled}
      disabledReason={meta.disabledReason}
      badge={
        <>
          <FeatureTip tip="wallCutouts" feature={t('binDesigner.wallCutouts')} />
          {blocksLid && (
            <span
              role="img"
              aria-label={t('binDesigner.lid.conflictBadgeLabel')}
              title={t('binDesigner.lid.conflictBadgeLabel')}
              className="inline-block h-1.5 w-1.5 rounded-full bg-danger"
            />
          )}
        </>
      }
      primaryControls={
        <div className="space-y-3">
          <ShapePicker
            options={SHAPE_OPTIONS.map(({ value, labelKey }) => ({ value, label: t(labelKey) }))}
            value={walls.shape}
            onChange={handlers.setShape}
            ariaLabel={t('binDesigner.wallCutouts')}
          />

          {/* Spatial side selector */}
          <SideSelector
            sides={sideStates}
            onToggle={(side) => handlers.toggleSide(side)}
            ariaLabel={t('binDesigner.wallCutouts')}
          />

          {openSideReason !== undefined && <LockedOpenSide reason={openSideReason} />}

          {showOpenCornerHint && <Hint>{t('binDesigner.wallCutouts.openCornerHint')}</Hint>}

          {/* Controls — shown when at least one side is active */}
          {activeSides.length > 0 && (
            <>
              <div className="flex items-center gap-1.5">
                <Button
                  type="button"
                  variant="ghost"
                  onClick={handlers.toggleLinked}
                  className={`flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-medium transition-colors ${
                    linked
                      ? 'bg-accent/10 text-accent hover:bg-accent/10 hover:text-accent'
                      : 'bg-surface-secondary text-content-tertiary hover:text-content-secondary'
                  }`}
                >
                  <LinkIcon linked={linked} />
                  {linked
                    ? t('binDesigner.wallCutouts.linked')
                    : t('binDesigner.wallCutouts.independent')}
                </Button>
              </div>

              {/* Shared controls (linked mode) */}
              {linked && sharedSide && (
                <CutoutTarget side="linked">
                  {sharedSide !== 'interior' && (
                    <OpenSideButton
                      open={activeSides.every((s) => s === 'interior' || openSides.includes(s))}
                      onClick={() => handlers.openSide(sharedSide)}
                    />
                  )}
                  <SizeControls
                    side={sharedSide}
                    cfg={walls[sharedSide]}
                    handlers={handlers}
                    spanLabel={t('binDesigner.wallCutouts.span')}
                    heightLabel={t('binDesigner.wallCutouts.height')}
                    step={STEP}
                  />
                  <PositionDisclosure
                    side={sharedSide}
                    cfg={walls[sharedSide]}
                    handlers={handlers}
                    t={t}
                  />
                  <CornersDisclosure
                    side={sharedSide}
                    walls={walls}
                    cfg={walls[sharedSide]}
                    handlers={handlers}
                    t={t}
                    step={CORNER_STEP}
                    seed={CORNER_SEED}
                  />
                </CutoutTarget>
              )}

              {/* Per-side controls (independent mode) */}
              {!linked &&
                SIDE_ORDER.filter((side) => walls[side].enabled).map((side) => (
                  <CutoutTarget key={side} side={side}>
                    <div className="flex items-center justify-between gap-2">
                      <label
                        id={`${sideLabelIdPrefix}-${side}`}
                        className="block text-xs font-medium text-content-secondary"
                      >
                        {t(`binDesigner.wallCutouts.${side}`)}
                      </label>
                      <OpenSideButton
                        open={openSides.includes(side)}
                        onClick={() => handlers.openSide(side)}
                        sideLabelId={`${sideLabelIdPrefix}-${side}`}
                      />
                    </div>
                    <SizeControls
                      side={side}
                      cfg={walls[side]}
                      handlers={handlers}
                      spanLabel={t('binDesigner.wallCutouts.span')}
                      heightLabel={t('binDesigner.wallCutouts.height')}
                      step={STEP}
                    />
                    <PositionDisclosure side={side} cfg={walls[side]} handlers={handlers} t={t} />
                    <CornersDisclosure
                      side={side}
                      walls={walls}
                      cfg={walls[side]}
                      handlers={handlers}
                      t={t}
                      step={CORNER_STEP}
                      seed={CORNER_SEED}
                    />
                  </CutoutTarget>
                ))}
            </>
          )}

          {/* Density expectation hint (issue #1882) — contextual */}
          {showDensityHint && (
            <Hint info={t('binDesigner.wallCutouts.densityHint')}>
              {t('binDesigner.wallCutouts.densityHintShort')}
            </Hint>
          )}

          {/* Interior walls */}
          <div className="border-t border-stroke-subtle/50 pt-2">
            <FeatureToggle
              label={t('binDesigner.wallCutouts.interior')}
              checked={walls.interior.enabled}
              onChange={() => handlers.toggleSide('interior')}
              primaryControls={
                // An outer opening carries its own profile through the
                // dividers, so the interior size no longer applies.
                interiorFollowsPaths ? (
                  <CutoutTarget side="interior">
                    <Hint>{t('binDesigner.wallCutouts.interiorPathHint')}</Hint>
                  </CutoutTarget>
                ) : linked ? undefined : (
                  <CutoutTarget side="interior">
                    <SizeControls
                      side="interior"
                      cfg={walls.interior}
                      handlers={handlers}
                      spanLabel={t('binDesigner.wallCutouts.span')}
                      heightLabel={t('binDesigner.wallCutouts.height')}
                      step={STEP}
                    />
                    <CornersDisclosure
                      side="interior"
                      walls={walls}
                      cfg={walls.interior}
                      handlers={handlers}
                      t={t}
                      step={CORNER_STEP}
                      seed={CORNER_SEED}
                    />
                  </CutoutTarget>
                )
              }
            />
          </div>
        </div>
      }
    />
  );
}
