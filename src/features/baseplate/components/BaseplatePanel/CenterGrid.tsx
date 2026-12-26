import { useState } from 'react';
import { batch } from '@/core/cqrs';
import { useLayoutStore } from '@/core/store/layout';
import type { Layout, StoredBaseplateParams } from '@/core/types';
import { Button } from '@/design-system';
import { useTranslation } from '@/i18n';
import { useMutations } from '@/shared/contexts/MutationsContext';
import { useMeasureUnit } from '@/shared/hooks/useMeasureUnit';
import {
  centerGrid,
  centerWholeCells,
  gridWrites,
  plateGridOf,
  sameMargins,
} from '@/shared/utils/centerGrid';
import type { CenteredGrid } from '@/shared/utils/centerGrid';
import { fitBinsToPlate } from '@/shared/utils/overhangTrim';
import { shortNameList, stashedBinNames } from '@/shared/utils/stashedBins';
import { endPreview, finishBaseplateParamsDrag, updateBaseplateParams } from './panelState';

interface CenterGridProps {
  readonly baseplateParams: StoredBaseplateParams;
}

/** The parts of the layout that the note and the offer are about. */
type CenteredState = Pick<Layout, 'drawer' | 'baseplateParams' | 'gridUnitMm' | 'gridUnitMmY'>;

interface Centered {
  readonly layout: CenteredState;
  /** The bins that the click sent to the stash. */
  readonly stashed: readonly string[];
}

// Each edit makes a new object, so the same references mean no edit since the click.
const isUnedited = (layout: Layout, since: CenteredState): boolean =>
  layout.drawer === since.drawer &&
  layout.baseplateParams === since.baseplateParams &&
  layout.gridUnitMm === since.gridUnitMm &&
  layout.gridUnitMmY === since.gridUnitMmY;

/**
 * Centers the grid with equal margins. A grid that ends in a half cell still
 * looks off-center then, so the button also offers the grid without it.
 */
export function CenterGrid({ baseplateParams }: CenterGridProps) {
  const t = useTranslation();
  const { symbol, readoutValue } = useMeasureUnit();
  const { updateDrawer, updateBin, moveBinToStaging } = useMutations();
  const layout = useLayoutStore((s) => s.layout);
  const [centered, setCentered] = useState<Centered | null>(null);

  const grid = plateGridOf(layout, baseplateParams);
  const shown = grid !== null && centered !== null && isUnedited(layout, centered.layout);
  const whole = shown ? centerWholeCells(grid) : null;
  const next =
    whole === null ? [] : stashedBinNames(layout, gridWrites(layout, baseplateParams, whole));
  if (grid === null) return null;

  const apply = (to: CenteredGrid): void => {
    const changes = to.width !== grid.width || to.depth !== grid.depth || !sameMargins(grid, to);
    let stashed: readonly string[] = [];
    endPreview();
    if (changes) {
      const writes = gridWrites(layout, baseplateParams, to);
      const { params, drawer } = writes;
      stashed = stashedBinNames(layout, writes);
      finishBaseplateParamsDrag();
      batch(() => {
        updateBaseplateParams(params);
        if (drawer !== null) updateDrawer(drawer);
        fitBinsToPlate(layout, () => useLayoutStore.getState().layout, {
          updateBin,
          moveBinToStaging,
        });
      });
    }
    setCentered({ layout: useLayoutStore.getState().layout, stashed });
  };

  const stashNote = (names: readonly string[]) =>
    names.length > 0 && (
      <p className="text-warning">
        {t('baseplate.centerGrid.stash', { count: names.length, names: shortNameList(names) })}
      </p>
    );

  return (
    <div className="space-y-1.5">
      <Button
        variant="secondary"
        fullWidth
        type="button"
        className="h-7 text-xs"
        onClick={() => apply(centerGrid(grid))}
      >
        {t('baseplate.centerGrid')}
      </Button>
      <div role="status" className="space-y-1.5 text-label leading-relaxed text-content-secondary">
        {shown && (
          <p>
            {t('baseplate.centerGrid.margins', {
              x: readoutValue(grid.paddingLeft),
              y: readoutValue(grid.paddingFront),
              unit: symbol,
            })}
          </p>
        )}
        {shown && stashNote(centered.stashed)}
        {whole !== null && (
          <p>
            {t('baseplate.centerGrid.halfCell', {
              width: whole.width,
              depth: whole.depth,
              x: readoutValue(whole.paddingLeft),
              y: readoutValue(whole.paddingFront),
              unit: symbol,
            })}
          </p>
        )}
        {stashNote(next)}
      </div>
      {whole !== null && (
        <Button
          variant="secondary"
          fullWidth
          type="button"
          className="h-7 text-xs"
          onClick={() => apply(whole)}
        >
          {t('baseplate.centerGrid.wholeCells')}
        </Button>
      )}
    </div>
  );
}
