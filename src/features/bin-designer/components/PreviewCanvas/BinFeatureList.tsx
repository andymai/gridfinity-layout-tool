import { useEffect, useMemo } from 'react';
import { flushSync } from 'react-dom';
import { useShallow } from 'zustand/react/shallow';
import { useSettingsStore } from '@/core/store/settings';
import { useVariantContext } from '@/features/bin-designer/hooks/useVariantContext';
import { jumpToDesignerControl } from '@/features/bin-designer/settingsManifest';
import {
  useDisplayedDesigner,
  useGetDisplayed,
} from '@/features/bin-designer/store/displayedDesign';
import { trackBinTool } from '@/features/bin-designer/utils/binEvents';
import { binFeatures } from '@/features/bin-designer/utils/binFeatures';
import { setPartHidden } from '@/features/bin-designer/utils/hidePart';
import { isLoosePart } from '@/features/bin-designer/utils/looseParts';
import { offerUndo } from '@/features/bin-designer/utils/offerUndo';
import { listedPartName } from '@/features/bin-designer/utils/partName';
import type { BinPart } from '@/features/bin-designer/utils/partRegions';
import { useTranslation } from '@/i18n';
import { FeatureList } from '@/shared/components/preview/features/FeatureList';
import { useFeatureFlag } from '@/shared/hooks/useFeatureFlag';

interface BinFeatureListProps {
  /** Measure and Recolor have the clicks on the bin, and a selected part needs them. */
  readonly onEndTool: () => void;
  /** Given where the list covers the settings, to make way once a row leads there. */
  readonly onLeave: (() => void) | null;
}

/** What the bin has, to find it on the model or in the settings, and what it could have. */
export function BinFeatureList({ onEndTool, onLeave }: BinFeatureListProps) {
  const t = useTranslation();
  const getDisplayed = useGetDisplayed();
  const { params, designId, shapeEditorOpen, selectedKey, setSelected, setHovered } =
    useDisplayedDesigner(
      useShallow((s) => ({
        params: s.params,
        designId: s.currentDesignId,
        shapeEditorOpen: s.ui.shapeEditorOpen,
        selectedKey: s.ui.selectedPartKey,
        setSelected: s.setSelectedPartKey,
        setHovered: s.setHoveredPartKey,
      }))
    );
  const nozzleSizeMm = useSettingsStore((s) => s.settings.printSettings.nozzleSizeMm);
  const variant = useVariantContext(designId);
  const hasTraySettings = useFeatureFlag('sliding_tray');
  const facts = useMemo(
    () => ({ nozzleSizeMm, shapeEditorOpen, hasTraySettings }),
    [nozzleSizeMm, shapeEditorOpen, hasTraySettings]
  );
  const { on, off } = useMemo(() => binFeatures(params, t, facts), [params, t, facts]);

  useEffect(() => trackBinTool('features'), []);

  const select = (key: string | null): void => {
    if (key !== null) onEndTool();
    if (key !== null && isLoosePart(key)) setPartHidden(getDisplayed(), key, false);
    setSelected(key);
  };
  const add = (id: string): readonly BinPart[] | null => {
    const feature = off.find((row) => row.id === id);
    if (!feature) return null;
    // The jump to its settings follows in this task, and needs them on the page.
    flushSync(() => feature.add(getDisplayed()));
    const added = binFeatures(getDisplayed().params, t, facts).on.find((row) => row.id === id);
    // Undo would take back the edit before this one.
    if (!added) return null;
    offerUndo(t('binDesigner.features.added', { name: feature.name }), t('common.undo'));
    return added.parts;
  };

  return (
    <FeatureList
      on={on.map((feature) => ({
        ...feature,
        parts: feature.parts.map((part) => ({
          key: part.key,
          name: listedPartName(part, params, t),
        })),
      }))}
      off={variant.isVariant || variant.isLoading ? [] : off}
      {...(variant.isVariant
        ? { note: t('binDesigner.variants.lockedHere', { name: variant.parentName }) }
        : {})}
      lightsParts
      {...{ selectedKey, onLeave }}
      onSelect={select}
      onHover={setHovered}
      onShowSettings={(id, options) => {
        const row = [...on, ...off].find((feature) => feature.id === id);
        if (row)
          jumpToDesignerControl(row.controlId, row.target, { ...options, opensFolds: false });
      }}
      onAdd={add}
    />
  );
}
