/**
 * Board/canvas settings shown in the inspector dock when nothing is selected,
 * so the panel stays useful instead of blank. Surfaces the editor-level
 * controls (snap, grid size) plus the read-only board footprint.
 */

import { Button, formatShortcut } from '@/design-system';
import { FeatureToggle } from '@/shared/components/FeatureToggle';
import { useTranslation } from '@/i18n';
import { SubHeader } from '@/shared/components/PanelText';
import { CutoutPlateSettings } from './CutoutPlateSettings';
import {
  CutoutFillControls,
  CutoutSpacingControls,
} from '@/features/bin-designer/components/controls';
import { getSegmentClass } from '@/shared/components/segmentedControlClasses';

const GRID_SIZES = [0.25, 0.5, 1, 2, 5] as const;

interface CutoutBoardSettingsProps {
  readonly gridSize: number;
  readonly onGridSizeChange: (size: number) => void;
  readonly snapEnabled: boolean;
  readonly onSnapToggle: (enabled: boolean) => void;
  readonly binWidth: number;
  readonly binDepth: number;
  readonly cutoutCount: number;
  /** A lid's holes are not held apart, so its board hides the rule. */
  readonly throughOnly?: boolean;
  /** Fill level, spacing and label plates shape pockets, not raised shapes. */
  readonly raised?: boolean;
}

function fmt(mm: number): string {
  return Number.isInteger(mm) ? String(mm) : String(Math.round(mm * 100) / 100);
}

export function CutoutBoardSettings({
  gridSize,
  onGridSizeChange,
  snapEnabled,
  onSnapToggle,
  binWidth,
  binDepth,
  cutoutCount,
  throughOnly = false,
  raised = false,
}: CutoutBoardSettingsProps) {
  const t = useTranslation();
  return (
    <div className="space-y-4 pt-3">
      {/* Selection guidance — kept distinct from the board settings below. */}
      <p className="text-label leading-relaxed text-content-tertiary">
        {t('binDesigner.cutoutEditor.inspectorEmptyHint')}
      </p>

      <div className="space-y-3 border-t border-stroke-subtle pt-3">
        <SubHeader>{t('binDesigner.cutoutEditor.boardSettings')}</SubHeader>

        <FeatureToggle
          label={t('binDesigner.cutouts.snap')}
          info={t('binDesigner.cutouts.snapHint', { mod: formatShortcut(['Mod']) })}
          checked={snapEnabled}
          onChange={() => onSnapToggle(!snapEnabled)}
        />

        {snapEnabled && (
          <div className="space-y-1">
            <span className="block text-micro text-content-tertiary">
              {t('binDesigner.gridSize')}
            </span>
            <div
              role="group"
              aria-label={t('binDesigner.gridSize')}
              className="inline-flex gap-0.5 rounded-lg bg-surface p-0.5"
            >
              {GRID_SIZES.map((size) => (
                <Button
                  key={size}
                  type="button"
                  variant="ghost"
                  onClick={() => onGridSizeChange(size)}
                  aria-pressed={gridSize === size}
                  className={`px-2 tabular-nums leading-none ${getSegmentClass(gridSize === size)}`}
                >
                  {fmt(size)}
                </Button>
              ))}
            </div>
          </div>
        )}

        <dl className="space-y-1 text-label">
          <div className="flex items-center justify-between">
            <dt className="text-content-tertiary">{t('binDesigner.cutoutEditor.boardSize')}</dt>
            <dd className="tabular-nums text-content-secondary">
              {fmt(binWidth)} × {fmt(binDepth)} mm
            </dd>
          </div>
          <div className="flex items-center justify-between">
            <dt className="text-content-tertiary">
              {raised
                ? t('binDesigner.raisedShapes.title')
                : t('binDesigner.cutoutEditor.boardCutouts')}
            </dt>
            <dd className="tabular-nums text-content-secondary">{cutoutCount}</dd>
          </div>
        </dl>
      </div>

      {/* Fill level: a bin-level plane, but the cutouts are cut from it, so the
          workspace has to expose it or the only control is in the sidebar. */}
      {!raised && (
        <div className="space-y-3 border-t border-stroke-subtle pt-3">
          <SubHeader>{t('binDesigner.cutouts.fillLevel')}</SubHeader>
          <CutoutFillControls />
        </div>
      )}

      {!throughOnly && !raised && (
        <div className="space-y-3 border-t border-stroke-subtle pt-3">
          <SubHeader>{t('binDesigner.cutouts.section.spacing')}</SubHeader>
          <CutoutSpacingControls />
        </div>
      )}

      {!raised && <CutoutPlateSettings />}
    </div>
  );
}
