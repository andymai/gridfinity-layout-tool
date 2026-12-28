/**
 * Shared look: the design-wide text style.
 *
 * The presets, the finish and the colour stay in view because they are what
 * most people change; every other knob folds into Fine tuning. The presets
 * exist because the type system has roughly a dozen fields and almost nobody
 * wants to assemble a coherent look out of them; the knobs exist because the
 * few who do should not be blocked by a curated list.
 *
 * Hovering or focusing a preset previews it through the real specimen, but
 * only once that preset's face has loaded: swapping in a "loading" placeholder
 * mid-hover would blank the one truthful preview the section has.
 */

import { useCallback, useState } from 'react';
import {
  Alert,
  Button,
  SegmentedControl,
  Select,
  Slider,
  Stepper,
  useSegmentFit,
} from '@/design-system';
import type { ReactNode } from 'react';
import { MoreDisclosure } from '@/shared/components/MoreDisclosure';
import type { SegmentedControlOption, SegmentMeasurement } from '@/design-system';
import {
  TEXT_CASES,
  TEXT_CUT_PROFILES,
  TEXT_FONT_FAMILIES,
  TEXT_PRESETS,
  TEXT_PRESET_IDS,
} from '@/features/bin-designer/types';
import type {
  TextCase,
  TextCutProfile,
  TextMode,
  TextPresetId,
  TextSizeMode,
} from '@/features/bin-designer/types';
import { cn } from '@/design-system/cn';
import { resolveEffectiveFont } from '@/shared/utils/typePlan';
import { useTypeMeasurer } from '@/shared/hooks/useTypeMeasurer';
import { AnchorPicker } from '../../controls/AnchorPicker';
import { TypeSpecimen } from '../../controls/TypeSpecimen';
import { FeatureToggle } from '../FeatureToggle';
import { FieldLabel, Hint, InfoDot, SubHeader, TextColorControl, TextFinishGrid } from '../shared';
import { COLUMN_CLASS, fitColumns } from '../shared/fitColumns';
import type { ColumnCount } from '../shared/fitColumns';
import { useTypeSection, TYPE_BOUNDS } from './useTypeSection';

const TEXT_MODE_OPTIONS: readonly TextMode[] = ['engrave', 'emboss', 'through-cut'] as const;
const SIZE_MODE_OPTIONS: readonly TextSizeMode[] = ['auto', 'fixed'] as const;

const PRESET_COLUMNS: ColumnCount = 2;
// The probe cell must carry the card's border and horizontal padding, so its
// width is what a card needs to hold its name and description on one line.
const PRESET_INSET = 'border px-2.5';
const PRESET_NAME = 'text-value';
const PRESET_DESC = 'text-micro';

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div>
      <FieldLabel>{label}</FieldLabel>
      {children}
    </div>
  );
}

export function TypeSection() {
  const { t, state, handlers } = useTypeSection();
  const { style } = state;

  // Hover/focus preview of a preset, gated on its face being loaded so the
  // specimen never trades a real rendering for a loading placeholder.
  const [previewId, setPreviewId] = useState<TextPresetId | null>(null);
  const previewStyle = previewId !== null ? { ...style, ...TEXT_PRESETS[previewId] } : null;
  const previewMeasurer = useTypeMeasurer(
    previewStyle ? [resolveEffectiveFont(previewStyle.font, previewStyle.mode)] : []
  );
  const specimenStyle = previewStyle && previewMeasurer !== null ? previewStyle : style;

  const caseOptions: SegmentedControlOption<TextCase>[] = TEXT_CASES.map((value) => ({
    value,
    label: t(`binDesigner.type.case.${value}`),
  }));
  const profileOptions: SegmentedControlOption<TextCutProfile>[] = TEXT_CUT_PROFILES.map(
    (value) => ({ value, label: t(`binDesigner.type.profile.${value}`) })
  );

  const fitPresets = useCallback(
    (measurement: SegmentMeasurement) => fitColumns(measurement, PRESET_COLUMNS),
    []
  );
  const { groupRef, probeRef, layout: presetColumns } = useSegmentFit(PRESET_COLUMNS, fitPresets);

  return (
    <div className="space-y-3">
      <div className="space-y-1">
        <SubHeader>{t('binDesigner.type.sharedLook')}</SubHeader>
        <Hint>{t('binDesigner.type.sharedLookHint')}</Hint>
      </div>

      <div className="space-y-1.5">
        <div
          ref={groupRef}
          role="group"
          aria-label={t('binDesigner.type.sharedLook')}
          className={cn('relative grid gap-1.5', COLUMN_CLASS[presetColumns])}
        >
          {/* Zero-size overflow-hidden wrapper: the probe's natural width must not
              reach an ancestor's scrollable overflow. */}
          <div
            aria-hidden="true"
            className="pointer-events-none invisible absolute top-0 left-0 h-0 w-0 overflow-hidden"
          >
            <div ref={probeRef} data-measure="" className="inline-flex w-max whitespace-nowrap">
              {TEXT_PRESET_IDS.map((id) => (
                <span key={id} className={cn('inline-flex shrink-0 flex-col', PRESET_INSET)}>
                  <span className={PRESET_NAME}>{t(`binDesigner.type.preset.${id}`)}</span>
                  <span className={PRESET_DESC}>{t(`binDesigner.type.preset.${id}.desc`)}</span>
                </span>
              ))}
            </div>
          </div>
          {TEXT_PRESET_IDS.map((id) => {
            const active = state.activePreset === id;
            return (
              <Button
                key={id}
                type="button"
                variant="ghost"
                touchTarget={false}
                aria-pressed={active}
                onClick={() => {
                  handlers.applyPreset(id);
                  setPreviewId(null);
                }}
                onMouseEnter={() => setPreviewId(id)}
                onMouseLeave={() => setPreviewId((p) => (p === id ? null : p))}
                onFocus={() => setPreviewId(id)}
                onBlur={() => setPreviewId((p) => (p === id ? null : p))}
                className={cn(
                  'h-auto min-w-0 flex-col items-start gap-0 rounded-md py-1.5 text-left font-normal transition-colors',
                  PRESET_INSET,
                  active
                    ? 'border-accent bg-accent/10 hover:bg-accent/10'
                    : 'border-stroke-subtle bg-surface-elevated hover:border-stroke-strong hover:bg-surface-elevated'
                )}
              >
                <span className={cn(PRESET_NAME, active ? 'text-accent' : 'text-content')}>
                  {t(`binDesigner.type.preset.${id}`)}
                </span>
                <span className={cn(PRESET_DESC, 'text-content-tertiary')}>
                  {t(`binDesigner.type.preset.${id}.desc`)}
                </span>
              </Button>
            );
          })}
        </div>
        {state.activePreset === null && (
          <p className="text-micro text-content-tertiary">{t('binDesigner.type.preset.custom')}</p>
        )}
      </div>

      <TypeSpecimen text={state.specimenText} style={specimenStyle} />

      <Field label={t('binDesigner.textMode')}>
        <TextFinishGrid modes={TEXT_MODE_OPTIONS} value={style.mode} onChange={handlers.setMode} />
      </Field>
      {state.stencilSubstituted && <Hint>{t('binDesigner.textMode.throughCutStencilNote')}</Hint>}
      {state.missingGlyphs.map(({ font, chars }) => (
        <Alert key={font} intent="warning">
          <p className="text-label leading-relaxed">
            {t('binDesigner.type.missingGlyphs', {
              font: t(`binDesigner.type.font.${font}`),
              chars: chars.join(' '),
            })}
          </p>
        </Alert>
      ))}
      <TextColorControl flat={style.mode === 'flat'} />

      {state.stemWarning && (
        <Alert intent="warning">
          <div className="space-y-1.5">
            <p className="text-label leading-relaxed">
              {t('binDesigner.type.stemWarningShort')}
              <span className="ml-1 inline-flex align-middle">
                <InfoDot aria-label={t('binDesigner.infoButton')}>
                  <p>{t('binDesigner.type.stemWarning')}</p>
                </InfoDot>
              </span>
            </p>
            {/* The measurement, not just the verdict: it is what tells the user
                how far they have to move, and it came from the built geometry. */}
            <p className="text-label leading-relaxed text-content-tertiary">
              {t('binDesigner.type.stemMeasured', {
                stem: state.stemWarning.minStemMm.toFixed(2),
                min: state.stemWarning.minPrintableStemMm.toFixed(1),
                size: state.stemWarning.fontSizeMm.toFixed(1),
              })}
            </p>
            {state.stemFixAction === null ? (
              <p className="text-label leading-relaxed">
                {state.stemOtherCaptionFull
                  ? t('binDesigner.type.stemNoRoomOther')
                  : t('binDesigner.type.stemNoRoom')}
              </p>
            ) : (
              <Button
                size="sm"
                variant="secondary"
                disabled={state.stemFixDisabled}
                onClick={handlers.fixStem}
              >
                {state.stemFixAction === 'deeperTabs'
                  ? t('binDesigner.labelTextDeeperTabs', { depth: state.deeperTabMm ?? 0 })
                  : t(`binDesigner.type.stemFix.${state.stemFixAction}`)}
              </Button>
            )}
          </div>
        </Alert>
      )}

      <MoreDisclosure label={t('binDesigner.type.advanced')}>
        <div className="space-y-3 pt-2">
          <Field label={t('binDesigner.type.font')}>
            <Select
              aria-label={t('binDesigner.type.font')}
              size="sm"
              fullWidth
              value={style.font}
              onChange={(e) =>
                handlers.setFont(e.target.value as (typeof TEXT_FONT_FAMILIES)[number])
              }
              options={TEXT_FONT_FAMILIES.map((font) => ({
                id: font,
                name: t(`binDesigner.type.font.${font}`),
              }))}
            />
          </Field>

          <Field label={t('binDesigner.type.case')}>
            <SegmentedControl
              aria-label={t('binDesigner.type.case')}
              activeStyle="accent"
              fullWidth
              size="sm"
              value={style.textCase}
              onChange={handlers.setTextCase}
              options={caseOptions}
            />
          </Field>

          <Field label={t('binDesigner.type.sizeMode')}>
            <SegmentedControl
              aria-label={t('binDesigner.type.sizeMode')}
              activeStyle="accent"
              fullWidth
              size="sm"
              value={style.sizeMode}
              onChange={handlers.setSizeMode}
              options={SIZE_MODE_OPTIONS.map((value) => ({
                value,
                label: t(`binDesigner.type.sizeMode.${value}`),
              }))}
            />
          </Field>

          {state.isFixedSize ? (
            <>
              <Field label={t('binDesigner.type.fixedSize')}>
                <Stepper
                  aria-label={t('binDesigner.type.fixedSize')}
                  value={style.fixedSize}
                  onStep={(delta) => handlers.step('fixedSize', delta)}
                  min={TYPE_BOUNDS.fixedSize.min}
                  max={TYPE_BOUNDS.fixedSize.max}
                  step={TYPE_BOUNDS.fixedSize.step}
                  size="sm"
                  fullWidth
                />
              </Field>
              <Hint>{t('binDesigner.type.fixedSizeHint')}</Hint>
            </>
          ) : (
            <div className="flex flex-col gap-2">
              <FeatureToggle
                label={t('binDesigner.type.snapToScale')}
                checked={style.snapToScale}
                onChange={() => handlers.setSnapToScale(!style.snapToScale)}
              />
              <FeatureToggle
                label={t('binDesigner.type.uniformAcrossWalls')}
                checked={style.uniformAcrossWalls}
                onChange={() => handlers.setUniformAcrossWalls(!style.uniformAcrossWalls)}
              />
            </div>
          )}

          {/* The anchor grid takes its own row rather than sitting beside the case
          control: three case options plus a 3x3 grid overflow the panel's width
          and clip each other's labels. */}
          <AnchorPicker
            value={style.anchor}
            onChange={handlers.setAnchor}
            caption={t('binDesigner.type.anchor')}
          />
          <Field label={t('binDesigner.type.tracking')}>
            <div className="space-y-1">
              <Slider
                value={style.tracking}
                onChange={handlers.setTracking}
                min={TYPE_BOUNDS.tracking.min}
                max={TYPE_BOUNDS.tracking.max}
                step={TYPE_BOUNDS.tracking.step}
                aria-label={t('binDesigner.type.tracking')}
              />
              <FeatureToggle
                label={t('binDesigner.type.autoTracking')}
                checked={style.autoTracking}
                onChange={() => handlers.setAutoTracking(!style.autoTracking)}
              />
            </div>
          </Field>
          <Field label={t('binDesigner.type.lineScale')}>
            <Stepper
              aria-label={t('binDesigner.type.lineScale')}
              value={style.lineScale}
              onStep={(delta) => handlers.step('lineScale', delta)}
              min={TYPE_BOUNDS.lineScale.min}
              max={TYPE_BOUNDS.lineScale.max}
              step={TYPE_BOUNDS.lineScale.step}
              size="sm"
              fullWidth
            />
          </Field>
          <Field label={t('binDesigner.type.margin')}>
            <Stepper
              aria-label={t('binDesigner.type.margin')}
              value={style.margin}
              onStep={(delta) => handlers.step('margin', delta)}
              min={TYPE_BOUNDS.margin.min}
              max={TYPE_BOUNDS.margin.max}
              step={TYPE_BOUNDS.margin.step}
              size="sm"
              fullWidth
            />
          </Field>
          <Field label={t('binDesigner.type.depth')}>
            <Stepper
              aria-label={t('binDesigner.type.depth')}
              value={style.depth}
              onStep={(delta) => handlers.step('depth', delta)}
              min={TYPE_BOUNDS.depth.min}
              max={TYPE_BOUNDS.depth.max}
              step={TYPE_BOUNDS.depth.step}
              size="sm"
              fullWidth
            />
          </Field>
          <Field label={t('binDesigner.type.profile')}>
            <SegmentedControl
              aria-label={t('binDesigner.type.profile')}
              activeStyle="accent"
              fullWidth
              size="sm"
              value={style.cutProfile}
              onChange={handlers.setCutProfile}
              options={profileOptions}
            />
          </Field>
          {state.isDrafted && (
            <Field label={t('binDesigner.type.draftAngle')}>
              <Stepper
                aria-label={t('binDesigner.type.draftAngle')}
                value={style.draftAngleDeg}
                onStep={(delta) => handlers.step('draftAngleDeg', delta)}
                min={TYPE_BOUNDS.draftAngleDeg.min}
                max={TYPE_BOUNDS.draftAngleDeg.max}
                step={TYPE_BOUNDS.draftAngleDeg.step}
                size="sm"
                fullWidth
              />
            </Field>
          )}
        </div>
      </MoreDisclosure>
    </div>
  );
}
