import { useCallback } from 'react';
import { FILAMENT_COLORS, SHORTCUTS } from '@/core/constants';
import { useHeaderFit } from '@/shared/hooks/useHeaderFit';
import { useResponsive } from '@/shared/hooks/useResponsive';
import { useTranslation } from '@/i18n';
import type { SplitViewMode } from '../../store/baseplatePageStore';
import type { CameraPreset } from '@/shared/utils/cameraPresets';
import type { Projection } from '@/shared/components/preview/CameraRig';
import {
  IconCut,
  IconMeasure,
  IconReset,
  IconWireframe,
  IconXray,
  IconPerspective,
  IconOrthographic,
} from '@/shared/components/preview/previewIcons';
import { PRESET_KEYS } from '@/shared/components/preview/previewKeys';
import { TOOLBAR_SCROLL } from '@/shared/components/preview/toolbarStyles';
import { trackViewToolUsed } from '@/shared/analytics/posthog/editorEvents';
import { PreviewColorChoices } from '@/shared/components/preview/PreviewColorChoices';
import { usePreviewColorMenu } from '@/shared/components/preview/usePreviewColorMenu';
import { VIEW_MODE_ICONS, PRESET_ICONS, PRESETS } from './previewConstants';
import type { ToolButtonForm } from './PreviewToolButton';
import { PreviewToolButton } from './PreviewToolButton';

const countColorMenu = (): void => trackViewToolUsed('baseplate', 'color');

const VIEW_MODES: readonly { readonly value: SplitViewMode; readonly labelKey: string }[] = [
  { value: 'assembled', labelKey: 'baseplate.viewAssembled' },
  { value: 'exploded', labelKey: 'baseplate.viewExploded' },
];

const PILL =
  'flex items-center overflow-hidden rounded-lg bg-surface-elevated/80 shadow-sm backdrop-blur';
const SEPARATOR = <div className="h-5 w-px shrink-0 bg-stroke-subtle/50" />;

interface BaseplatePreviewControlsProps {
  readonly activePreset: CameraPreset | null;
  readonly isSplit: boolean;
  readonly splitViewMode: SplitViewMode;
  readonly filamentColor: string;
  readonly projection: Projection;
  readonly wireframe: boolean;
  readonly xray: boolean;
  readonly cutOn: boolean;
  readonly cutPanelOpen: boolean;
  readonly measuring: boolean;
  readonly onCameraPreset: (preset: CameraPreset) => void;
  readonly onResetView: () => void;
  readonly onViewModeChange: (mode: SplitViewMode) => void;
  readonly onColorChange: (color: string) => void;
  readonly onToggleProjection: () => void;
  readonly onToggleWireframe: () => void;
  readonly onToggleXray: () => void;
  readonly onCutPress: () => void;
  readonly onToggleMeasure: () => void;
}

/** Floating toolbar over the 3D view. */
export function BaseplatePreviewControls({
  activePreset,
  isSplit,
  splitViewMode,
  filamentColor,
  projection,
  wireframe,
  xray,
  cutOn,
  cutPanelOpen,
  measuring,
  onCameraPreset,
  onResetView,
  onViewModeChange,
  onColorChange,
  onToggleProjection,
  onToggleWireframe,
  onToggleXray,
  onCutPress,
  onToggleMeasure,
}: BaseplatePreviewControlsProps) {
  const t = useTranslation();
  // The room that the labels take depends on the language and on which buttons
  // show, so the bar is measured. Without room for them it is icons with tooltips.
  const barContent = [t('common.reset'), isSplit, projection].join('|');
  const { part: barRef, form: fitted } = useHeaderFit(2, barContent);
  // The only switch between the two toolbars. A CSS breakpoint on top of it would
  // be measured in rem, so the toolbar shown and the way its color list closes
  // could disagree.
  const { isMobile } = useResponsive();
  const {
    open: colorPickerOpen,
    setOpen: setColorPickerOpen,
    desktopRef: desktopPickerRef,
  } = usePreviewColorMenu(countColorMenu, !isMobile);

  const handleColorSelect = useCallback(
    (color: string) => {
      onColorChange(color);
      setColorPickerOpen(false);
    },
    [onColorChange, setColorPickerOpen]
  );

  const colorChoices = (
    <PreviewColorChoices
      colors={FILAMENT_COLORS}
      previewColor={filamentColor}
      onColorSelect={handleColorSelect}
      label={t('baseplate.filamentColor')}
    />
  );

  const barForm: ToolButtonForm = fitted === 0 ? 'labels' : 'icons';
  const form = isMobile ? 'touch' : barForm;
  const perspective = projection === 'perspective';

  const viewModes = isSplit && (
    <div className={PILL}>
      {VIEW_MODES.map(({ value, labelKey }) => {
        const Icon = VIEW_MODE_ICONS[value];
        const label = t(labelKey);
        const active = splitViewMode === value;
        return (
          <PreviewToolButton
            key={value}
            form={form}
            icon={<Icon />}
            text={label}
            name={label}
            tooltip={label}
            onClick={() => onViewModeChange(value)}
            active={active}
            pressed={active}
          />
        );
      })}
    </div>
  );

  const tools = (
    <>
      {PRESETS.map(({ key, labelKey }) => {
        const Icon = PRESET_ICONS[key];
        const view = t(labelKey);
        const active = activePreset === key;
        return (
          <PreviewToolButton
            key={key}
            form={form}
            icon={<Icon />}
            text={view}
            shortcut={PRESET_KEYS[key]}
            name={t('binDesigner.cameraPresetAria', { view, key: PRESET_KEYS[key] })}
            tooltip={`${view} (${PRESET_KEYS[key]})`}
            onClick={() => onCameraPreset(key)}
            active={active}
            pressed={active}
          />
        );
      })}
      {SEPARATOR}
      <PreviewToolButton
        form={form}
        icon={<IconReset />}
        text={t('common.reset')}
        name={t('baseplate.resetView')}
        tooltip={t('baseplate.resetView')}
        onClick={onResetView}
      />
      <PreviewToolButton
        form={form}
        icon={<IconWireframe />}
        text={t('binDesigner.wire')}
        name={t('binDesigner.toggleWireframeModeKeyboardShortcut')}
        tooltip={t('binDesigner.toggleWireframe')}
        onClick={onToggleWireframe}
        active={wireframe}
        pressed={wireframe}
      />
      <PreviewToolButton
        form={form}
        icon={<IconXray />}
        text={t('baseplate.xray')}
        name={t('baseplate.toggleXrayKeyboardShortcut')}
        tooltip={t('baseplate.toggleXray')}
        onClick={onToggleXray}
        active={xray}
        pressed={xray}
      />
      <PreviewToolButton
        form={form}
        icon={<IconCut />}
        text={t('previewCut.title')}
        name={t('previewCut.title')}
        tooltip={
          isMobile
            ? t('previewCut.title')
            : t('previewCut.tooltip', { key: SHORTCUTS.TOGGLE_CUT.toUpperCase() })
        }
        onClick={onCutPress}
        active={cutOn}
        pressed={cutOn}
        expanded={cutPanelOpen}
      />
      <PreviewToolButton
        form={form}
        icon={<IconMeasure />}
        text={t('binDesigner.measure.short')}
        name={t('binDesigner.measure.toggleAria')}
        tooltip={t('binDesigner.measure.toggle')}
        onClick={onToggleMeasure}
        active={measuring}
        pressed={measuring}
      />
      <PreviewToolButton
        form={form}
        icon={perspective ? <IconPerspective /> : <IconOrthographic />}
        text={
          perspective ? t('baseplate.projectionPerspective') : t('baseplate.projectionOrthographic')
        }
        name={t('baseplate.toggleProjectionKeyboardShortcut')}
        tooltip={t('baseplate.toggleProjection')}
        onClick={onToggleProjection}
        pressed={!perspective}
      />
      {SEPARATOR}
      <PreviewToolButton
        form={form}
        icon={
          <span
            className="inline-block h-4 w-4 rounded border border-stroke-subtle/50"
            style={{ backgroundColor: filamentColor }}
          />
        }
        text={t('common.color')}
        name={t('baseplate.filamentColor')}
        tooltip={t('baseplate.filamentColor')}
        onClick={() => setColorPickerOpen((v) => !v)}
        expanded={colorPickerOpen}
      />
    </>
  );

  if (!isMobile) {
    return (
      <div className="pointer-events-none absolute inset-x-2 top-2 flex justify-end">
        <div
          className={`pointer-events-auto relative ${fitted === 1 ? TOOLBAR_SCROLL.wrapper : ''}`}
          ref={desktopPickerRef}
        >
          <div
            className={`flex items-center gap-2 whitespace-nowrap ${fitted === 1 ? TOOLBAR_SCROLL.bar : ''}`}
            ref={barRef}
          >
            {viewModes}
            <div className={PILL}>{tools}</div>
          </div>
          {colorPickerOpen && (
            <div className="absolute right-0 top-full z-50 mt-2 rounded-lg border border-stroke-subtle bg-surface-elevated p-3 shadow-xl">
              {colorChoices}
            </div>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="absolute inset-x-2 top-2 z-30 flex flex-wrap gap-2">
      {viewModes}
      {/* Scrolls sideways: a narrow phone cannot fit every control in the row. */}
      <div className="flex max-w-full items-center overflow-x-auto rounded-lg bg-surface-elevated/80 shadow-sm backdrop-blur [scrollbar-width:none]">
        {tools}
      </div>
      {colorPickerOpen && (
        <div className="fixed inset-0 z-50">
          {/* oxlint-disable-next-line jsx-a11y/click-events-have-key-events, jsx-a11y/no-static-element-interactions -- decorative backdrop, keyboard users dismiss via Escape */}
          <div className="absolute inset-0 bg-black/40" onClick={() => setColorPickerOpen(false)} />
          <div className="absolute inset-x-0 bottom-0 rounded-t-2xl bg-surface-elevated p-4 pb-[calc(1rem+env(safe-area-inset-bottom))] shadow-xl">
            <div className="mx-auto mb-3 h-1 w-8 rounded-full bg-stroke-subtle/50" />
            <p className="mb-3 text-sm font-medium text-content">{t('baseplate.filamentColor')}</p>
            {colorChoices}
          </div>
        </div>
      )}
    </div>
  );
}
