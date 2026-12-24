import { useEffect } from 'react';
import { DEFAULT_BASEPLATE_PARAMS } from '@/core/baseplateDefaults';
import { useLayoutStore } from '@/core/store/layout';
import { useTranslation } from '@/i18n';
import { trackViewToolUsed } from '@/shared/analytics/posthog/editorEvents';
import { FeatureList } from '@/shared/components/preview/features/FeatureList';
import type { ResolvedBaseplateParams } from '@/shared/types/bin';
import { usePlateParts } from '../../hooks/usePlateParts';
import { selectedPart, useBaseplatePageStore } from '../../store/baseplatePageStore';
import type { PlatePartKey } from '../../utils/plateParts';
import { updateBaseplateParams } from '../BaseplatePanel/panelState';
import { offerPlateUndo, showPlateControl } from './plateActions';
import { plateFeatures } from './plateFeatures';
import { platePartName } from './platePartName';

interface PlateFeatureListProps {
  readonly params: ResolvedBaseplateParams;
  readonly stacking: boolean;
  /** Off while there is no plate on screen that can light up a part. */
  readonly lightsParts: boolean;
  /** Measure has the clicks on the plate, and a selected part needs them. */
  readonly onEndTool: () => void;
  /** Given where the list covers the settings, to make way once a row leads there. */
  readonly onLeave: (() => void) | null;
}

export function PlateFeatureList({
  params,
  stacking,
  lightsParts,
  onEndTool,
  onLeave,
}: PlateFeatureListProps) {
  const t = useTranslation();
  const stored = useLayoutStore((s) => s.layout.baseplateParams ?? DEFAULT_BASEPLATE_PARAMS);
  const isSplit = useBaseplatePageStore((s) => s.tiling?.isSplit === true);
  const selectedKey = useBaseplatePageStore(selectedPart);
  const setSelected = useBaseplatePageStore((s) => s.setSelectedPart);
  const setHovered = useBaseplatePageStore((s) => s.setHoveredPart);
  const parts = usePlateParts(params);
  const { on, off } = plateFeatures(stored, parts, t, { isSplit, stacking });

  useEffect(() => trackViewToolUsed('baseplate', 'features'), []);

  const keyOf = (key: string | null): PlatePartKey | null =>
    parts.find((part) => part.key === key)?.key ?? null;
  const select = (key: string | null): void => {
    if (key !== null) onEndTool();
    setSelected(keyOf(key));
  };
  const add = (id: string): readonly [] | null => {
    const feature = off.find((row) => row.id === id);
    if (!feature) return null;
    updateBaseplateParams(feature.patch);
    offerPlateUndo(t('binDesigner.features.added', { name: feature.name }), t('common.undo'));
    return [];
  };

  return (
    <FeatureList
      on={on.map((feature) => ({
        ...feature,
        parts: feature.parts.map((part) => ({ key: part.key, name: platePartName(part, t) })),
      }))}
      {...{ off, lightsParts, selectedKey, onLeave }}
      onSelect={select}
      onHover={(key) => setHovered(keyOf(key))}
      onShowSettings={(id, options) => {
        const row = [...on, ...off].find((feature) => feature.id === id);
        if (row) showPlateControl(row.controlId, options);
      }}
      onAdd={add}
    />
  );
}
