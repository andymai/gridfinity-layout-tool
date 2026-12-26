import { useState } from 'react';
import { batch } from '@/core/cqrs';
import { resolveDrawerUpdate } from '@/core/cqrs/v2/domain/drawer/updateDrawer';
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
import type { CenteredGrid, PlateGrid } from '@/shared/utils/centerGrid';
import { finishBaseplateParamsDrag, updateBaseplateParams } from './panelState';

const MAX_NAMES = 5;

const gridKey = (layoutId: string | null, grid: Omit<PlateGrid, 'gridUnitMm' | 'gridUnitMmY'>) =>
  [
    layoutId,
    grid.width,
    grid.depth,
    grid.paddingLeft,
    grid.paddingRight,
    grid.paddingFront,
    grid.paddingBack,
  ].join();

function stashedNames(layout: Layout, params: StoredBaseplateParams, to: CenteredGrid): string[] {
  const { drawer } = gridWrites(layout, params, to);
  if (drawer === null) return [];
  const stashed = new Set(resolveDrawerUpdate(layout, drawer).displacedBinIds);
  return layout.bins
    .filter((bin) => stashed.has(bin.id))
    .map((bin) => bin.label.trim() || `${bin.width} × ${bin.depth}`);
}

const shortList = (names: readonly string[]): string =>
  names.slice(0, MAX_NAMES).join(', ') + (names.length > MAX_NAMES ? '…' : '');

/**
 * Centers the grid with equal margins. A grid that ends in a half cell still
 * looks off-center then, so the button also offers the grid without it.
 */
export function CenterGrid({
  baseplateParams,
}: {
  readonly baseplateParams: StoredBaseplateParams;
}) {
  const t = useTranslation();
  const { symbol, readoutValue } = useMeasureUnit();
  const { updateDrawer } = useMutations();
  const layout = useLayoutStore((s) => s.layout);
  const layoutId = useLayoutStore((s) => s.activeLayoutId);
  // The grid that the last click left, so the note and the offer end with any other edit.
  const [centeredKey, setCenteredKey] = useState<string | null>(null);

  const grid = plateGridOf(layout, baseplateParams);
  const shown = grid !== null && centeredKey === gridKey(layoutId, grid);
  const whole = shown ? centerWholeCells(grid) : null;
  const names = whole === null ? [] : stashedNames(layout, baseplateParams, whole);
  if (grid === null) return null;

  const apply = (to: CenteredGrid): void => {
    const changes = to.width !== grid.width || to.depth !== grid.depth || !sameMargins(grid, to);
    if (changes) {
      const { params, drawer } = gridWrites(layout, baseplateParams, to);
      finishBaseplateParamsDrag();
      batch(() => {
        updateBaseplateParams(params);
        if (drawer !== null) updateDrawer(drawer);
      });
    }
    setCenteredKey(gridKey(layoutId, to));
  };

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
        {names.length > 0 && (
          <p className="text-warning">
            {t('baseplate.centerGrid.stash', { count: names.length, names: shortList(names) })}
          </p>
        )}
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
