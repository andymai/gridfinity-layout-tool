/**
 * Overlay control buttons for the 3D preview.
 * Camera presets, reset view, wireframe toggle, and color picker.
 */

import { useCallback } from 'react';
import type { ReactNode } from 'react';
import { useTranslation } from '@/i18n';
import { Button, IconButton } from '@/design-system';
import { CATEGORY_COLOR_PALETTE } from '@/core/constants';
import { useHeaderFit } from '@/shared/hooks/useHeaderFit';
import { useResponsive } from '@/shared/hooks/useResponsive';
import {
  IconFront,
  IconSide,
  IconTop,
  IconIso,
  IconReset,
  IconWireframe,
  IconXray,
  IconPerspective,
  IconOrthographic,
  IconAssembled,
  IconExploded,
  IconMeasure,
  IconCut,
} from '@/shared/components/preview/previewIcons';

import type { Projection } from '@/shared/components/preview/CameraRig';
import { PreviewColorChoices } from '@/shared/components/preview/PreviewColorChoices';
import { TOOLBAR_OFF, TOOLBAR_ON, TOOLBAR_SCROLL } from '@/shared/components/preview/toolbarStyles';
import { usePreviewBackgroundSwatch } from '@/shared/components/preview/usePreviewBackgroundSwatch';
import { usePreviewColorMenu } from '@/shared/components/preview/usePreviewColorMenu';
import type { SnowControl } from '@/shared/components/preview/Snow';
import { SizesToggle } from './SizesToggle';
import { SnowToggle } from './SnowToggle';
import { trackBinTool } from '@/features/bin-designer/utils/binEvents';
import type { CameraPreset } from '@/shared/utils/cameraPresets';

/** View mode for split bin preview */
export type SplitViewMode = 'assembled' | 'exploded';

/** Split view modes for toggle iteration (extracted to avoid i18n literal lint) */
const countColorMenu = (): void => trackBinTool('color');

const SPLIT_VIEW_MODES: readonly SplitViewMode[] = ['assembled', 'exploded'];

interface PreviewControlsProps {
  wireframe: boolean;
  xray: boolean;
  projection: Projection;
  previewColor: string;
  activePreset: CameraPreset | null;
  onWireframeToggle: () => void;
  onXrayToggle: () => void;
  cutOn: boolean;
  cutPanelOpen: boolean;
  onCutPress: () => void;
  onProjectionToggle: () => void;
  onColorChange: (color: string) => void;
  onCameraPreset: (preset: CameraPreset) => void;
  onResetView: () => void;
  /** Whether the bin needs splitting (controls toggle visibility) */
  needsSplit?: boolean;
  /** Current split view mode */
  splitViewMode?: SplitViewMode;
  /** Callback when split view mode changes */
  onSplitViewModeChange?: (mode: SplitViewMode) => void;
  /** When true, hides the Color button and its popover (a proposed design's preview). */
  hideColorPicker?: boolean;
  /** Multi-color mode: the Color popover offers only the preview background. */
  backgroundOnly?: boolean;
  /** Whether the 3D measuring tool owns pointer picks (#3696). */
  measureActive?: boolean;
  onMeasureToggle?: () => void;
  /** The design canvas offers Show all sizes; a proposed design's preview does not. */
  showSizesToggle?: boolean;
  /** Absent out of season, and on a proposed design's preview. */
  snow?: SnowControl;
}

const PRESETS: Array<{ key: CameraPreset; labelKey: string; shortcut: string }> = [
  { key: 'front', labelKey: 'workshop.view.front', shortcut: '1' },
  { key: 'side', labelKey: 'workshop.view.side', shortcut: '2' },
  { key: 'top', labelKey: 'workshop.view.top', shortcut: '3' },
  { key: 'isometric', labelKey: 'workshop.view.isometric', shortcut: '4' },
];

const VIEW_MODE_ICONS: Record<SplitViewMode, () => ReactNode> = {
  assembled: IconAssembled,
  exploded: IconExploded,
};

const PRESET_ICONS: Record<CameraPreset, () => ReactNode> = {
  front: IconFront,
  side: IconSide,
  top: IconTop,
  isometric: IconIso,
};

export function PreviewControls({
  wireframe,
  xray,
  projection,
  previewColor,
  activePreset,
  onWireframeToggle,
  onXrayToggle,
  cutOn,
  cutPanelOpen,
  onCutPress,
  onProjectionToggle,
  onColorChange,
  onCameraPreset,
  onResetView,
  needsSplit,
  splitViewMode,
  onSplitViewModeChange,
  hideColorPicker,
  backgroundOnly = false,
  measureActive,
  onMeasureToggle,
  showSizesToggle = false,
  snow,
}: PreviewControlsProps) {
  const t = useTranslation();
  // The room that the labels take depends on the language and on which buttons
  // show, so the bar is measured. Without room for them it is icons with tooltips.
  const barContent = [
    ...[t('common.reset'), needsSplit, projection, backgroundOnly],
    snow !== undefined,
  ].join('|');
  const { part: barRef, form } = useHeaderFit(2, barContent);
  const labelClass = form === 0 ? 'inline' : 'hidden';
  // The only switch between the two toolbars. A CSS breakpoint on top of it would
  // be measured in rem, so the toolbar shown and the way its color list closes
  // could disagree.
  const { isMobile } = useResponsive();
  const {
    open: colorPickerOpen,
    setOpen: setColorPickerOpen,
    desktopRef: desktopPickerRef,
  } = usePreviewColorMenu(countColorMenu, !isMobile);
  const backgroundSwatch = usePreviewBackgroundSwatch();
  const colorButtonLabel = backgroundOnly
    ? t('previewBackground.title')
    : t('binDesigner.changePreviewColor');
  const colorButtonSwatch = backgroundOnly ? backgroundSwatch : previewColor;

  const handleColorSelect = useCallback(
    (color: string) => {
      onColorChange(color);
      setColorPickerOpen(false);
    },
    [onColorChange, setColorPickerOpen]
  );

  const colorChoices = (
    <PreviewColorChoices
      colors={CATEGORY_COLOR_PALETTE}
      previewColor={previewColor}
      onColorSelect={handleColorSelect}
      label={t('binDesigner.previewColorOptions')}
      backgroundOnly={backgroundOnly}
    />
  );

  return (
    <>
      {/* Desktop: horizontal toolbar in top-right */}
      <div
        className={`pointer-events-none absolute inset-x-2 top-2 ${isMobile ? 'hidden' : 'flex'} justify-end`}
      >
        <div
          className={`pointer-events-auto relative ${form === 1 ? TOOLBAR_SCROLL.wrapper : ''}`}
          ref={desktopPickerRef}
        >
          <div
            className={`flex items-center gap-2 whitespace-nowrap ${form === 1 ? TOOLBAR_SCROLL.bar : ''}`}
            ref={barRef}
          >
            {/* Assembled / Exploded toggle — separate pill (only when split) */}
            {needsSplit && splitViewMode && onSplitViewModeChange && (
              <div className="flex items-center rounded-lg bg-surface-elevated/80 shadow-sm backdrop-blur overflow-hidden">
                {SPLIT_VIEW_MODES.map((mode) => {
                  const Icon = VIEW_MODE_ICONS[mode];
                  const isActive = splitViewMode === mode;
                  const modeLabel =
                    mode === 'assembled'
                      ? t('binDesigner.splitAssembled')
                      : t('binDesigner.splitExploded');
                  return (
                    <Button
                      key={mode}
                      type="button"
                      variant="ghost"
                      size="sm"
                      touchTarget={false}
                      onClick={() => onSplitViewModeChange(mode)}
                      className={`flex items-center gap-1 rounded-none px-2.5 py-1.5 text-label font-medium transition-colors min-h-[28px] touch-manipulation ${
                        isActive ? TOOLBAR_ON : TOOLBAR_OFF
                      }`}
                      aria-pressed={isActive}
                      aria-label={modeLabel}
                      title={modeLabel}
                    >
                      <Icon />
                      <span className={labelClass}>{modeLabel}</span>
                    </Button>
                  );
                })}
              </div>
            )}

            <div className="flex items-center rounded-lg bg-surface-elevated/80 shadow-sm backdrop-blur overflow-hidden">
              {/* Camera presets group */}
              {PRESETS.map(({ key, labelKey, shortcut }) => {
                const label = t(labelKey);
                const Icon = PRESET_ICONS[key];
                const isActive = activePreset === key;
                return (
                  <Button
                    key={key}
                    type="button"
                    variant="ghost"
                    size="sm"
                    touchTarget={false}
                    onClick={() => onCameraPreset(key)}
                    className={`flex items-center gap-1 rounded-none px-2.5 py-1.5 text-label font-medium transition-colors min-h-[28px] touch-manipulation ${
                      isActive ? TOOLBAR_ON : TOOLBAR_OFF
                    }`}
                    title={`${label} (${shortcut})`}
                    aria-label={t('binDesigner.cameraPresetAria', { view: label, key: shortcut })}
                    aria-pressed={isActive}
                  >
                    <Icon />
                    <span className={labelClass}>{label}</span>
                    <kbd
                      className={`${labelClass} text-micro font-normal ${isActive ? 'text-content-secondary' : 'text-content-tertiary'}`}
                    >
                      {shortcut}
                    </kbd>
                  </Button>
                );
              })}
              <div className="w-px h-5 bg-stroke-subtle/50" />

              <Button
                type="button"
                variant="ghost"
                size="sm"
                touchTarget={false}
                onClick={onResetView}
                className="flex items-center gap-1 rounded-none px-2.5 py-1.5 text-label font-medium text-content-secondary transition-colors hover:bg-surface-hover hover:text-content min-h-[28px] touch-manipulation"
                title={t('binDesigner.resetView')}
                aria-label={t('binDesigner.resetCameraViewKeyboardShortcutR')}
              >
                <IconReset />
                <span className={labelClass}>{t('common.reset')}</span>
              </Button>

              {/* Wireframe toggle */}
              <Button
                type="button"
                variant="ghost"
                size="sm"
                touchTarget={false}
                onClick={onWireframeToggle}
                className={`flex items-center gap-1 rounded-none px-2.5 py-1.5 text-label font-medium transition-colors min-h-[28px] touch-manipulation ${
                  wireframe ? TOOLBAR_ON : TOOLBAR_OFF
                }`}
                title={t('binDesigner.toggleWireframe')}
                aria-label={t('binDesigner.toggleWireframeModeKeyboardShortcut')}
                aria-pressed={wireframe}
              >
                <IconWireframe />
                <span className={labelClass}>{t('binDesigner.wire')}</span>
              </Button>

              {/* X-ray toggle */}
              <Button
                type="button"
                variant="ghost"
                size="sm"
                touchTarget={false}
                onClick={onXrayToggle}
                className={`flex items-center gap-1 rounded-none px-2.5 py-1.5 text-label font-medium transition-colors min-h-[28px] touch-manipulation ${
                  xray ? TOOLBAR_ON : TOOLBAR_OFF
                }`}
                title={t('binDesigner.toggleXray')}
                aria-label={t('binDesigner.toggleXrayKeyboardShortcut')}
                aria-pressed={xray}
              >
                <IconXray />
                <span className={labelClass}>{t('binDesigner.xray')}</span>
              </Button>

              {/* Cut view */}
              <Button
                type="button"
                variant="ghost"
                size="sm"
                touchTarget={false}
                onClick={onCutPress}
                className={`flex items-center gap-1 rounded-none px-2.5 py-1.5 text-label font-medium transition-colors min-h-[28px] touch-manipulation ${
                  cutOn ? TOOLBAR_ON : TOOLBAR_OFF
                }`}
                title={t('previewCut.tooltip', { key: 'S' })}
                aria-label={t('previewCut.title')}
                aria-pressed={cutOn}
                aria-expanded={cutPanelOpen}
              >
                <IconCut />
                <span className={labelClass}>{t('previewCut.title')}</span>
              </Button>

              {showSizesToggle && <SizesToggle compact={false} labelClass={labelClass} />}

              {/* Measure toggle */}
              {onMeasureToggle && (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  touchTarget={false}
                  onClick={onMeasureToggle}
                  className={`flex items-center gap-1 rounded-none px-2.5 py-1.5 text-label font-medium transition-colors min-h-[28px] touch-manipulation ${
                    measureActive ? TOOLBAR_ON : TOOLBAR_OFF
                  }`}
                  title={t('binDesigner.measure.toggle')}
                  aria-label={t('binDesigner.measure.toggleAria')}
                  aria-pressed={measureActive === true}
                >
                  <IconMeasure />
                  <span className={labelClass}>{t('binDesigner.measure.short')}</span>
                </Button>
              )}

              {/* Projection toggle (perspective ↔ orthographic) */}
              <Button
                type="button"
                variant="ghost"
                size="sm"
                touchTarget={false}
                onClick={onProjectionToggle}
                className="flex items-center gap-1 rounded-none px-2.5 py-1.5 text-label font-medium text-content-secondary transition-colors hover:bg-surface-hover hover:text-content min-h-[28px] touch-manipulation"
                title={t('binDesigner.toggleProjection')}
                aria-label={t('binDesigner.toggleProjectionKeyboardShortcut')}
                aria-pressed={projection === 'orthographic'}
              >
                {projection === 'perspective' ? <IconPerspective /> : <IconOrthographic />}
                <span className={labelClass}>
                  {projection === 'perspective'
                    ? t('binDesigner.projectionPerspective')
                    : t('binDesigner.projectionOrthographic')}
                </span>
              </Button>

              {!hideColorPicker && (
                <>
                  <div className="w-px h-5 bg-stroke-subtle/50" />

                  {/* Color picker button */}
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    touchTarget={false}
                    onClick={() => setColorPickerOpen((v) => !v)}
                    className="flex items-center gap-1.5 rounded-none px-2.5 py-1.5 text-label font-medium text-content-secondary transition-colors hover:bg-surface-hover hover:text-content min-h-[28px] touch-manipulation"
                    title={colorButtonLabel}
                    aria-label={colorButtonLabel}
                    aria-expanded={colorPickerOpen}
                  >
                    <span
                      className="inline-block h-4 w-4 rounded border border-stroke-subtle/50"
                      style={{ backgroundColor: colorButtonSwatch }}
                    />
                    <span className={labelClass}>
                      {backgroundOnly ? t('previewBackground.title') : t('common.color')}
                    </span>
                  </Button>
                </>
              )}
              {snow && <SnowToggle snow={snow} compact={false} />}
            </div>
          </div>

          {/* Color picker dropdown - outside overflow-hidden container */}
          {!hideColorPicker && colorPickerOpen && (
            <div className="absolute right-0 top-full z-50 mt-2 rounded-lg border border-stroke-subtle bg-surface-elevated p-3 shadow-xl">
              {colorChoices}
            </div>
          )}
        </div>
      </div>

      {/* Mobile: single compact horizontal strip at top edge */}
      <div className={`absolute inset-x-2 top-2 z-30 space-y-1.5 ${isMobile ? '' : 'hidden'}`}>
        {/* Assembled / Exploded toggle (mobile, only when split) */}
        {needsSplit && splitViewMode && onSplitViewModeChange && (
          <div className="flex items-center rounded-lg bg-surface-elevated/80 shadow-sm backdrop-blur overflow-hidden w-fit">
            {SPLIT_VIEW_MODES.map((mode) => {
              const Icon = VIEW_MODE_ICONS[mode];
              const isActive = splitViewMode === mode;
              return (
                <Button
                  key={mode}
                  type="button"
                  variant="ghost"
                  touchTarget={false}
                  onClick={() => onSplitViewModeChange(mode)}
                  className={`flex items-center justify-center gap-1 rounded-none min-w-[44px] min-h-[44px] px-3 py-2 text-label font-medium transition-colors touch-manipulation ${
                    isActive ? TOOLBAR_ON : TOOLBAR_OFF
                  }`}
                  aria-pressed={isActive}
                >
                  <Icon />
                  <span>
                    {mode === 'assembled'
                      ? t('binDesigner.splitAssembled')
                      : t('binDesigner.splitExploded')}
                  </span>
                </Button>
              );
            })}
          </div>
        )}
        {/* Scrolls sideways: a narrow phone cannot fit every control in the row. */}
        <div className="flex max-w-full items-center rounded-lg bg-surface-elevated/80 shadow-sm backdrop-blur overflow-x-auto [scrollbar-width:none]">
          {/* First, because the end of the row can be out of sight. */}
          {snow && <SnowToggle snow={snow} compact />}
          {/* Camera presets */}
          {PRESETS.map(({ key, labelKey, shortcut }) => {
            const label = t(labelKey);
            const Icon = PRESET_ICONS[key];
            const isActive = activePreset === key;
            return (
              <IconButton
                key={key}
                type="button"
                touchTarget={false}
                pressed={isActive}
                onClick={() => onCameraPreset(key)}
                className={`flex items-center justify-center rounded-none min-w-[44px] min-h-[44px] p-2 transition-colors touch-manipulation ${
                  isActive ? TOOLBAR_ON : TOOLBAR_OFF
                }`}
                title={`${label} (${shortcut})`}
                aria-label={t('binDesigner.cameraPresetShortAria', { view: label })}
              >
                <Icon />
              </IconButton>
            );
          })}
          <div className="w-px h-5 bg-stroke-subtle/50" />

          {/* Reset */}
          <IconButton
            type="button"
            touchTarget={false}
            onClick={onResetView}
            className="flex items-center justify-center rounded-none min-w-[44px] min-h-[44px] p-2 text-content-secondary transition-colors hover:bg-surface-hover hover:text-content touch-manipulation"
            title={t('binDesigner.resetView')}
            aria-label={t('binDesigner.resetCameraViewKeyboardShortcutR')}
          >
            <IconReset />
          </IconButton>

          {/* Wireframe */}
          <IconButton
            type="button"
            touchTarget={false}
            pressed={wireframe}
            onClick={onWireframeToggle}
            className={`flex items-center justify-center rounded-none min-w-[44px] min-h-[44px] p-2 transition-colors touch-manipulation ${
              wireframe ? TOOLBAR_ON : TOOLBAR_OFF
            }`}
            title={t('binDesigner.toggleWireframe')}
            aria-label={t('binDesigner.toggleWireframeModeKeyboardShortcut')}
          >
            <IconWireframe />
          </IconButton>

          {/* Measure */}
          {onMeasureToggle && (
            <IconButton
              type="button"
              touchTarget={false}
              pressed={measureActive === true}
              onClick={onMeasureToggle}
              className={`flex items-center justify-center rounded-none min-w-[44px] min-h-[44px] p-2 transition-colors touch-manipulation ${
                measureActive ? TOOLBAR_ON : TOOLBAR_OFF
              }`}
              title={t('binDesigner.measure.toggle')}
              aria-label={t('binDesigner.measure.toggleAria')}
            >
              <IconMeasure />
            </IconButton>
          )}

          {showSizesToggle && <SizesToggle compact />}

          {/* X-ray */}
          <IconButton
            type="button"
            touchTarget={false}
            pressed={xray}
            onClick={onXrayToggle}
            className={`flex items-center justify-center rounded-none min-w-[44px] min-h-[44px] p-2 transition-colors touch-manipulation ${
              xray ? TOOLBAR_ON : TOOLBAR_OFF
            }`}
            title={t('binDesigner.toggleXray')}
            aria-label={t('binDesigner.toggleXrayKeyboardShortcut')}
          >
            <IconXray />
          </IconButton>

          {/* Cut view */}
          <IconButton
            type="button"
            touchTarget={false}
            pressed={cutOn}
            onClick={onCutPress}
            className={`flex items-center justify-center rounded-none min-w-[44px] min-h-[44px] p-2 transition-colors touch-manipulation ${
              cutOn ? TOOLBAR_ON : TOOLBAR_OFF
            }`}
            title={t('previewCut.title')}
            aria-label={t('previewCut.title')}
            aria-expanded={cutPanelOpen}
          >
            <IconCut />
          </IconButton>

          {/* Projection toggle */}
          <IconButton
            type="button"
            touchTarget={false}
            pressed={projection === 'orthographic'}
            onClick={onProjectionToggle}
            className="flex items-center justify-center rounded-none min-w-[44px] min-h-[44px] p-2 text-content-secondary transition-colors hover:bg-surface-hover hover:text-content touch-manipulation"
            title={t('binDesigner.toggleProjection')}
            aria-label={t('binDesigner.toggleProjectionKeyboardShortcut')}
          >
            {projection === 'perspective' ? <IconPerspective /> : <IconOrthographic />}
          </IconButton>

          {!hideColorPicker && (
            <>
              {/* Spacer to push color picker to right */}
              <div className="flex-1" />

              {/* Color picker */}
              <IconButton
                type="button"
                touchTarget={false}
                onClick={() => setColorPickerOpen((v) => !v)}
                className="flex items-center justify-center rounded-none min-w-[44px] min-h-[44px] p-2 text-content-secondary transition-colors hover:bg-surface-hover hover:text-content touch-manipulation"
                title={colorButtonLabel}
                aria-label={colorButtonLabel}
                aria-expanded={colorPickerOpen}
              >
                <span
                  className="inline-block h-4 w-4 rounded border border-stroke-subtle/50"
                  style={{ backgroundColor: colorButtonSwatch }}
                />
              </IconButton>
            </>
          )}
        </div>
      </div>

      {/* Mobile color picker — bottom sheet style overlay */}
      {!hideColorPicker && colorPickerOpen && isMobile && (
        <div className="fixed inset-0 z-50">
          {/* oxlint-disable-next-line jsx-a11y/click-events-have-key-events, jsx-a11y/no-static-element-interactions -- decorative backdrop, keyboard users dismiss via Escape */}
          <div className="absolute inset-0 bg-black/40" onClick={() => setColorPickerOpen(false)} />
          {/* Sheet */}
          <div className="absolute inset-x-0 bottom-0 rounded-t-2xl bg-surface-elevated p-4 pb-[calc(1rem+env(safe-area-inset-bottom))] shadow-xl">
            <div className="mx-auto mb-3 h-1 w-8 rounded-full bg-stroke-subtle/50" />
            <p className="mb-3 text-sm font-medium text-content">{colorButtonLabel}</p>
            {colorChoices}
          </div>
        </div>
      )}
    </>
  );
}
