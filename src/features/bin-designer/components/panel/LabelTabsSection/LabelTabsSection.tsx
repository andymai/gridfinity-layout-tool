/**
 * Label tabs section.
 *
 * Ordered content-first: the label type (what the captions become) and then the
 * captions themselves. Everything below is how they are shaped, and the bulky
 * geometry and text styling fold into collapsed groups so the default view is
 * the text and little else.
 */

import { MoreDisclosure } from '@/shared/components/MoreDisclosure';
import { useCallback, useState } from 'react';
import { FeatureToggle } from '../FeatureToggle';
import { FeatureTip } from '../../FeatureTip';
import { getSegmentClass, SEGMENT_GROUP_CLASS } from '@/shared/components/segmentedControlClasses';
import { Button, Stepper, InfoIcon, SegmentedControl } from '@/design-system';
import { DESIGNER_CONSTRAINTS } from '../../../constants';
import type { LabelTabAlignment, LabelTabEdges } from '../../../types';
import {
  LABEL_PLATE_FIT_OFFSET_MAX,
  LABEL_PLATE_FIT_OFFSET_MIN,
  LABEL_PLATE_FIT_OFFSET_STEP,
} from '@/shared/constants/labelPlates';
import type { LabelSocketStyle } from '@/shared/constants/labelPlates';
import { FieldLabel, LabelInfo, OptionNotes } from '../shared';
import { LabelTextList } from './LabelTextList';
import { LabelListFold } from '@/features/bin-designer/components/panel/LabelTabsSection/LabelListFold';
import { LabelSectionWarnings } from './LabelSectionWarnings';
import { LabelColorControls } from './LabelColorControls';
import { LabelPlatesControls } from './LabelPlatesControls';
import { LabelFitSampleButton } from './LabelFitSampleButton';
import { useLabelTabsSection } from './useLabelTabsSection';
import type { LabelWarningGroup } from './useLabelTabsSection';
import type { LabelTabMode } from '../../../types';
import { LabelTabShapeControls } from './LabelTabShapeControls';
import { LabelTabTextStyleControls } from './LabelTabTextStyleControls';

const ALIGNMENT_OPTIONS: LabelTabAlignment[] = ['left', 'center', 'right'];
const EDGES_OPTIONS: LabelTabEdges[] = ['back', 'front', 'both'];
const TAB_MODE_OPTIONS: LabelTabMode[] = ['text', 'socket'];
const SOCKET_STYLE_OPTIONS: readonly LabelSocketStyle[] = ['clickIn', 'slideChannel'];

/** Collapsible groups below the label text. Every one starts closed: the text
 *  IS the section, and these are how it gets shaped. */
type LabelGroupId = LabelWarningGroup | 'text' | 'colors' | 'plateFit';
const EMPTY_GROUPS: ReadonlySet<LabelGroupId> = new Set();

export function LabelTabsSection() {
  const { state, handlers, meta, t } = useLabelTabsSection();

  // Controlled rather than `defaultExpanded`, so a warning's jump link can open
  // the group that owns its control.
  const [expandedGroups, setExpandedGroups] = useState<ReadonlySet<LabelGroupId>>(EMPTY_GROUPS);
  const setGroupExpanded = useCallback((group: LabelGroupId, open: boolean) => {
    setExpandedGroups((prev) => {
      const next = new Set(prev);
      if (open) next.add(group);
      else next.delete(group);
      return next;
    });
  }, []);
  const expandGroup = useCallback(
    (group: LabelWarningGroup) => setGroupExpanded(group, true),
    [setGroupExpanded]
  );

  const groupTitles = {
    placement: t('binDesigner.labelPlacementGroup'),
    shape: t('binDesigner.tabShapeGroup'),
    text: t('binDesigner.tabTextGroup'),
    colors: t('binDesigner.labelColorsGroup'),
  } as const;

  // tabHeightMm is a resolved plane, not the typed value — round it like
  // tabWidthMm so a fractional shelf can't print its full float expansion.
  const dimensionsReadout = `${state.tabWidthMm} × ${state.label.depth}${
    state.heightIsExplicit ? ` × ${Math.round(state.tabHeightMm * 10) / 10}` : ''
  } mm`;

  const plateFitReadout = [
    t(`binDesigner.socketStyle.${state.label.socketStyle ?? 'clickIn'}`),
    // Technical readout, deliberately untranslated.
    `${(state.label.plateFitOffset ?? 0).toFixed(2)} mm`,
  ].join(' · ');

  const placementReadout = [
    t(`binDesigner.tabEdges.${state.label.edges ?? 'back'}`),
    state.spanning ? t('binDesigner.labelTextPerRow') : t('binDesigner.labelTextPerCompartment'),
  ].join(' · ');

  // Depth is shown only for the finishes that cut or raise to it; the depth
  // figure itself stays untranslated, like dimensionsReadout.
  const { mode: textMode, font: textFont, depth: textDepth } = state.textDefaults;
  const textStyleReadout = [
    t(`binDesigner.textMode.${textMode}`),
    t(`binDesigner.type.font.${textFont}`),
    ...(textMode === 'engrave' || textMode === 'emboss' ? [`${textDepth} mm`] : []),
  ].join(' · ');

  // Marks a collapsed group holding an active warning. The message itself has
  // already escaped to section level; this is what ties it back to its home.
  const warningBadge = (group: LabelWarningGroup) =>
    state.warnings.some((w) => w.group === group) && !expandedGroups.has(group) ? (
      <InfoIcon size="xs" className="text-warning" />
    ) : undefined;

  // The list stays in `primaryControls` rather than a Customize child: that area
  // is clipped at a fixed max-height/overflow-hidden, so a long list (up to 144
  // rows) would be cut off. Here it flows full-height under the panel's scrollbar.
  const labelText = (
    <LabelTextList
      rows={state.textRows}
      spanning={state.spanning}
      perCompartmentUnavailable={state.rowsForced ? t('binDesigner.plateSpanningNote') : undefined}
      onToggleSpan={handlers.toggleSpan}
      onCommit={handlers.commitText}
      onClearAll={handlers.clearAllText}
      onWiden={state.canWidenTabs ? handlers.widenTabs : undefined}
      deeperTabsMm={state.deeperTabsMm}
      onDeepen={handlers.deepenTabs}
      deepenDisabled={state.reportStale}
      focusIndex={state.spanning ? null : state.labelFocusCompartmentId}
      onFocusChange={state.spanning ? undefined : handlers.setLabelFocusCompartmentId}
      onPickOnGrid={state.spanning ? undefined : handlers.pickLabelOnGrid}
      onPlateWidthChange={handlers.setCompartmentPlateWidth}
      onPlateIconChange={handlers.setCompartmentPlateIcon}
      onTabToggle={
        state.spanning ||
        (state.textRows.length < 2 && !state.textRows.some((r) => r.tabOff === true))
          ? undefined
          : handlers.setCompartmentLabelTab
      }
      suggestedName={state.binNameSuggestion?.name}
      onApplySuggestedName={handlers.applyBinNameSuggestion}
      layoutLabelFillsBlank={state.layoutLabelFillsBlank}
    />
  );

  const toggle = (
    <FeatureToggle
      label={t('binDesigner.labelTabs')}
      checked={state.label.enabled}
      onChange={handlers.toggleLabelTabs}
      disabledReason={meta.disabledReason}
      badge={<FeatureTip tip="labelTabs" feature={t('binDesigner.labelTabs')} />}
      primaryControls={
        <>
          {/* Label type leads because it decides what the captions below become:
              cut into the bin, or engraved on separately printed plates (#2666)
              — which in socket mode also gives each row a plate to size. */}
          <div>
            <span className="mb-1 flex items-center gap-1.5 text-label text-content-tertiary">
              {t('binDesigner.tabMode')}
              <FeatureTip
                tip="labelPlates"
                feature={t('binDesigner.tabMode.socket')}
                detail={
                  <OptionNotes
                    options={[
                      {
                        label: t('binDesigner.tabMode.socket'),
                        note: t('binDesigner.tabMode.socketHint'),
                      },
                    ]}
                  />
                }
              />
            </span>
            <SegmentedControl
              aria-label={t('binDesigner.tabMode')}
              fullWidth
              value={state.label.mode ?? 'text'}
              onChange={handlers.setTabMode}
              options={TAB_MODE_OPTIONS.map((option) => {
                const lock = option === 'socket' ? state.socketLock : undefined;
                return {
                  value: option,
                  label: t(`binDesigner.tabMode.${option}`),
                  disabled: lock !== undefined,
                  title: lock,
                };
              })}
            />
          </div>

          {labelText}

          <LabelListFold />

          {state.isSocketMode && (
            <>
              <div>
                <span className="mb-1 flex items-center gap-1.5 text-label text-content-tertiary">
                  {t('binDesigner.socketStyle')}
                  <LabelInfo label={t('binDesigner.socketStyle')}>
                    <OptionNotes
                      options={[
                        {
                          label: t('binDesigner.socketStyle.slideChannel'),
                          note: t('binDesigner.socketStyle.slideHint'),
                        },
                      ]}
                    />
                  </LabelInfo>
                </span>
                <div
                  role="group"
                  aria-label={t('binDesigner.socketStyle')}
                  className={SEGMENT_GROUP_CLASS}
                >
                  {SOCKET_STYLE_OPTIONS.map((option) => {
                    const current = state.label.socketStyle ?? 'clickIn';
                    return (
                      <Button
                        key={option}
                        type="button"
                        variant="ghost"
                        touchTarget={false}
                        onClick={() => handlers.setSocketStyle(option)}
                        aria-pressed={current === option}
                        className={`flex-1 ${getSegmentClass(current === option)}`}
                      >
                        {t(`binDesigner.socketStyle.${option}`)}
                      </Button>
                    );
                  })}
                </div>
              </div>
              {(state.label.socketStyle ?? 'clickIn') === 'clickIn' && (
                <FeatureToggle
                  label={t('binDesigner.socketRemovalHole')}
                  checked={state.label.removalHole === true}
                  onChange={() => handlers.setRemovalHole(state.label.removalHole !== true)}
                  info={t('binDesigner.socketRemovalHoleHint')}
                />
              )}
              {state.rowsForced && (
                <p className="flex items-start gap-1 text-xs text-content-tertiary">
                  <InfoIcon size="xs" className="mt-0.5 shrink-0" />
                  <span>{t('binDesigner.plateSpanningNote')}</span>
                </p>
              )}
              {/* The preview tessellates a bounded number of plates so a large
                  grid can't stall the editing loop — say so rather than let a
                  partial set look like the whole design. */}
              {state.omittedPlateCount > 0 && (
                <p className="flex items-start gap-1 text-xs text-content-tertiary">
                  <InfoIcon size="xs" className="mt-0.5 shrink-0" />
                  <span>
                    {t('binDesigner.labelPlatesOmitted', {
                      shown: state.shownPlateCount,
                      total: state.shownPlateCount + state.omittedPlateCount,
                    })}
                  </span>
                </p>
              )}
              <MoreDisclosure
                label={t('binDesigner.plateFitGroup')}
                summary={plateFitReadout}
                open={expandedGroups.has('plateFit')}
                onOpenChange={(open) => setGroupExpanded('plateFit', open)}
              >
                <div className="min-w-0">
                  <span className="mb-1 flex items-center gap-1 text-xs font-medium text-content-secondary">
                    {t('binDesigner.plateFitOffset')}
                    <span title={t('binDesigner.plateFitOffsetHint')} className="inline-flex">
                      <InfoIcon size="xs" className="text-content-tertiary" />
                    </span>
                  </span>
                  <Stepper
                    value={state.label.plateFitOffset ?? 0}
                    onChange={handlers.setPlateFitOffset}
                    onStep={(delta) =>
                      handlers.setPlateFitOffset(
                        Math.round(
                          Math.min(
                            LABEL_PLATE_FIT_OFFSET_MAX,
                            Math.max(
                              LABEL_PLATE_FIT_OFFSET_MIN,
                              (state.label.plateFitOffset ?? 0) +
                                delta * LABEL_PLATE_FIT_OFFSET_STEP
                            )
                          ) * 100
                        ) / 100
                      )
                    }
                    min={LABEL_PLATE_FIT_OFFSET_MIN}
                    max={LABEL_PLATE_FIT_OFFSET_MAX}
                    step={LABEL_PLATE_FIT_OFFSET_STEP}
                    // Without 2-decimal rendering the default toFixed(1) shows
                    // every 0.05 step as its 0.1 neighbor — the control looks
                    // stuck even though the store moves in 0.05 increments.
                    inputDecimals={2}
                    size="md"
                    aria-label={t('binDesigner.plateFitOffset')}
                  />
                </div>
                <LabelFitSampleButton />
              </MoreDisclosure>
              <LabelPlatesControls />
            </>
          )}

          <LabelSectionWarnings
            warnings={state.warnings}
            expandedGroups={expandedGroups}
            onJumpToGroup={expandGroup}
            groupTitles={groupTitles}
          />

          {/* Placement: which edges carry a tab, and where the tab sits across
              its compartment. Both answer "where does the label go". */}
          <MoreDisclosure
            label={groupTitles.placement}
            summary={placementReadout}
            open={expandedGroups.has('placement')}
            onOpenChange={(open) => setGroupExpanded('placement', open)}
            badge={warningBadge('placement')}
          >
            <div className="space-y-3">
              <div>
                <FieldLabel>{t('binDesigner.tabEdges')}</FieldLabel>
                <div
                  role="group"
                  aria-label={t('binDesigner.tabEdges')}
                  className={SEGMENT_GROUP_CLASS}
                >
                  {EDGES_OPTIONS.map((option) => {
                    const current = state.label.edges ?? 'back';
                    return (
                      <Button
                        key={option}
                        type="button"
                        variant="ghost"
                        touchTarget={false}
                        onClick={() => handlers.setTabEdges(option)}
                        aria-pressed={current === option}
                        className={`flex-1 ${getSegmentClass(current === option)}`}
                      >
                        {t(`binDesigner.tabEdges.${option}`)}
                      </Button>
                    );
                  })}
                </div>
                {state.tabsTooDeep && (
                  <div className="mt-1 flex items-start gap-2 text-xs text-warning">
                    <InfoIcon size="xs" className="mt-0.5 shrink-0" />
                    <span className="flex-1">{t('binDesigner.tabBothCollisionWarning')}</span>
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      touchTarget={false}
                      onClick={handlers.autoFixDimensions}
                      className="shrink-0 px-0 font-medium text-accent hover:bg-transparent hover:text-accent/80"
                    >
                      {t('binDesigner.tabAutoFix')}
                    </Button>
                  </div>
                )}
              </div>

              {/* Alignment — hidden at width=100% because the control has no
                  visible effect when the tab spans the whole column (#1898).
                  Socket mode is the exception even at 100%: `applySocket`
                  positions the POCKET inside the tab by the same field, and a
                  per-compartment plate override can leave that pocket far
                  narrower than the shelf it sits on. */}
              {(state.isSocketMode ||
                state.label.width < DESIGNER_CONSTRAINTS.MAX_LABEL_TAB_WIDTH) && (
                <div>
                  <span className="mb-1 flex items-center gap-1 text-xs font-medium text-content-secondary">
                    {t('binDesigner.tabAlignment')}
                    <span title={t('binDesigner.tabAlignmentHint')} className="inline-flex">
                      <InfoIcon size="xs" className="text-content-tertiary" />
                    </span>
                  </span>
                  <div
                    role="group"
                    aria-label={t('binDesigner.tabAlignment')}
                    className={SEGMENT_GROUP_CLASS}
                  >
                    {ALIGNMENT_OPTIONS.map((option) => (
                      <Button
                        key={option}
                        type="button"
                        variant="ghost"
                        touchTarget={false}
                        onClick={() => handlers.setTabAlignment(option)}
                        aria-pressed={state.label.alignment === option}
                        className={`flex-1 ${getSegmentClass(state.label.alignment === option)}`}
                      >
                        {t(`binDesigner.alignment.${option}`)}
                      </Button>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </MoreDisclosure>

          <LabelTabShapeControls
            state={state}
            handlers={handlers}
            t={t}
            title={groupTitles.shape}
            summary={dimensionsReadout}
            expanded={expandedGroups.has('shape')}
            onExpandedChange={(open) => setGroupExpanded('shape', open)}
            badge={warningBadge('shape')}
          />

          {/* Engraving styles the printed-in text; irrelevant when the tab
              face carries a socket instead. */}
          {!state.isSocketMode && (
            <LabelTabTextStyleControls
              state={state}
              handlers={handlers}
              t={t}
              title={groupTitles.text}
              summary={textStyleReadout}
              expanded={expandedGroups.has('text')}
              onExpandedChange={(open) => setGroupExpanded('text', open)}
            />
          )}

          <MoreDisclosure
            label={groupTitles.colors}
            open={expandedGroups.has('colors')}
            onOpenChange={(open) => setGroupExpanded('colors', open)}
          >
            <LabelColorControls />
          </MoreDisclosure>
        </>
      }
    />
  );

  return state.label.enabled ? (
    toggle
  ) : (
    <div className="space-y-2">
      {toggle}
      <LabelListFold />
    </div>
  );
}
