import { useMemo } from 'react';
import { useShallow } from 'zustand/react/shallow';
import type { PreparedCall } from '@/agent/client/session';
import { prepareAppearanceChanges } from '@/agent/changes/appearanceChanges';
import type { SettingDiff } from '@/agent/changes/settingsPatch';
import { useSettingsStore } from '@/core/store';
import { useTranslation } from '@/i18n';
import type { TFunction } from '@/i18n';
import { useAppearancePreviewShown } from '@/shared/hooks/appearancePreview';
import { PREVIEW_BACKGROUND_PRESETS } from '@/shared/utils/previewBackground';
import type { AppearanceCallData } from '../../utils/appearanceCalls';
import type { AskAiMode } from '../../utils/askAiMode';
import type { SettingRow } from '../../utils/settingRows';
import { AskAiSettingGroups } from '../AskAiSettingChanges';

const LABELS: Readonly<Record<string, string>> = {
  theme: 'settings.theme',
  accentColor: 'settings.accentColor',
  uiDensity: 'settings.uiDensity',
  previewBackground: 'settings.previewBackground',
};

function shownValue(path: string, value: unknown, t: TFunction): string {
  const text = String(value);
  if (path === 'previewBackground') {
    const preset = PREVIEW_BACKGROUND_PRESETS.find((entry) => entry.value === text);
    return preset ? t(preset.nameKey) : text;
  }
  return t(`${LABELS[path]}.${text}`);
}

const rowsOf = (changes: readonly SettingDiff[], t: TFunction): SettingRow[] =>
  changes.map(({ path, from, to }) => ({
    path,
    label: t(LABELS[path] ?? path),
    from: shownValue(path, from, t),
    to: shownValue(path, to, t),
  }));

/** The appearance settings that a proposed change moves, each with its old and new value. */
export function AskAiAppearanceChanges({
  call,
  previewing,
  toolMode,
}: {
  readonly call: PreparedCall;
  readonly previewing: boolean;
  /** The tool on screen, which shows the preview background only in Bins and Baseplate. */
  readonly toolMode: AskAiMode | null;
}) {
  const t = useTranslation();
  const shown = useAppearancePreviewShown();
  // The settings can change while the card waits, so the rows follow them, as Apply does.
  const live = useSettingsStore(
    useShallow((s) => ({
      theme: s.settings.theme,
      accentColor: s.settings.accentColor,
      uiDensity: s.settings.uiDensity,
      previewBackground: s.settings.previewBackground,
    }))
  );
  const data = call.data as AppearanceCallData | null;
  const now = useMemo(() => prepareAppearanceChanges(live, data?.input), [live, data]);
  const changes = now.kind === 'preview' ? now.changes : (data?.changes ?? []);
  const moves = (path: string): boolean => changes.some((change) => change.path === path);
  const densityMoves = moves('uiDensity');
  const inPreviewTool = toolMode === 'designer' || toolMode === 'baseplate';
  const backdropHidden = moves('previewBackground') && !inPreviewTool;
  // Only the theme and the accent show in every tool; the density waits for Apply.
  const showsHere =
    moves('theme') || moves('accentColor') || (moves('previewBackground') && inPreviewTool);
  return (
    <div className="space-y-2.5 border-t border-stroke-subtle px-3.5 py-3">
      <AskAiSettingGroups
        groups={[
          { group: 'appearance', label: t('settings.tabs.appearance'), rows: rowsOf(changes, t) },
        ]}
      />
      {now.kind === 'refused' && now.data.outcome === 'refused' && (
        <p className="text-xs text-warning" role="status">
          {t('askAi.change.refusedAppearance', { reason: now.data.reason })}
        </p>
      )}
      {backdropHidden && (
        <p className="text-xs text-content-secondary">{t('askAi.appearance.backgroundWhere')}</p>
      )}
      {densityMoves && (
        <p className="text-xs text-content-secondary">{t('askAi.appearance.densityAtApply')}</p>
      )}
      {previewing && shown && showsHere && (
        <p className="text-xs text-content-tertiary">{t('askAi.appearance.previewing')}</p>
      )}
    </div>
  );
}
