import { useMemo } from 'react';
import { useShallow } from 'zustand/react/shallow';
import type { PreparedCall } from '@/agent/client/session';
import { prepareAppearanceChanges } from '@/agent/changes/appearanceChanges';
import { isLayoutDefault, isPreviewable } from '@/agent/contract';
import { useHalfGridModeStore, useLabsStore, useLayoutStore, useSettingsStore } from '@/core/store';
import { useTranslation } from '@/i18n';
import { useAppearancePreviewShown } from '@/shared/hooks/appearancePreview';
import { getFractionalBinIds } from '@/shared/utils/halfGridConstraints';
import { spaceMouseCatalogValues } from '@/shared/spacemouse/catalogSettings';
import { useSpaceMouseStore } from '@/shared/spacemouse/settingsStore';
import { catalogSettings } from '../../utils/appearanceCalls';
import type { AppearanceCallData } from '../../utils/appearanceCalls';
import type { AskAiMode } from '../../utils/askAiMode';
import { catalogRows, labsWarnings } from '../../utils/settingRows';
import { AskAiSettingGroups } from '../AskAiSettingChanges';

/** The catalog settings that a proposed change moves, each with its old and new value. */
export function AskAiAppearanceChanges({
  call,
  previewing,
  behind = false,
  toolMode,
}: {
  readonly call: PreparedCall;
  readonly previewing: boolean;
  readonly behind?: boolean;
  /** The tool on screen, which shows the preview background only in Bins and Baseplate. */
  readonly toolMode: AskAiMode | null;
}) {
  const t = useTranslation();
  const shown = useAppearancePreviewShown();
  // The settings can change while the card waits, so the rows follow them, as Apply does.
  const settings = useSettingsStore((s) => s.settings);
  const spaceMouse = useSpaceMouseStore(useShallow(spaceMouseCatalogValues));
  const labs = useLabsStore((s) => s.preferences);
  const halfGridMode = useHalfGridModeStore((s) => s.halfGridMode);
  const halfUnitBins = useLayoutStore((s) => getFractionalBinIds(s.layout.bins).length);
  const live = useMemo(
    () => catalogSettings(settings, spaceMouse, labs, halfGridMode),
    [settings, spaceMouse, labs, halfGridMode]
  );
  const data = call.data as AppearanceCallData | null;
  const now = useMemo(
    () => prepareAppearanceChanges(live, data?.input, { halfUnitBins }),
    [live, data, halfUnitBins]
  );
  const changes = now.kind === 'preview' ? now.changes : (data?.changes ?? []);
  const moves = (path: string): boolean => changes.some((change) => change.path === path);
  const densityMoves = moves('uiDensity');
  const defaultsMove = changes.some(({ path }) => isLayoutDefault(path));
  const inPreviewTool = toolMode === 'designer' || toolMode === 'baseplate';
  const backdropHidden = moves('previewBackground') && !inPreviewTool;
  const showsHere = changes.some(
    ({ path }) => isPreviewable(path) && (path !== 'previewBackground' || inPreviewTool)
  );
  return (
    <div className="space-y-2.5 border-t border-stroke-subtle px-3.5 py-3">
      <AskAiSettingGroups groups={catalogRows(changes, t)} />
      {labsWarnings(changes, t).map(({ path, name, warning }) => (
        <p key={path} className="text-xs text-warning">
          <span className="font-medium">{name}: </span>
          {warning}
        </p>
      ))}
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
      {defaultsMove && (
        <p className="text-xs text-content-secondary">{t('askAi.appearance.newLayoutsOnly')}</p>
      )}
      {previewing && shown && showsHere && (
        <p className="text-xs text-content-tertiary">
          {t(behind ? 'askAi.change.closeToSee' : 'askAi.appearance.previewing')}
        </p>
      )}
    </div>
  );
}
