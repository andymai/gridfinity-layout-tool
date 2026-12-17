import {
  BREAKPOINTS,
  CONSTRAINTS,
  DEFAULT_LAYOUT_NAME,
  generateCategoryId,
  generateLayerId,
  getDefaultDrawerSize,
} from '@/core/constants';
import { gridUnits, heightUnits, mm } from '@/core/types';
import type { Layout } from '@/core/types';
import { sameJson } from '@/shared/utils/stableJson';

/** The layout that the app makes by itself when this browser holds none. */
export function createStartingLayout(viewportWidth?: number): Layout {
  const { width, depth, height } = getDefaultDrawerSize(viewportWidth);
  return {
    version: '1.0',
    name: DEFAULT_LAYOUT_NAME,
    drawer: { width: gridUnits(width), depth: gridUnits(depth), height: heightUnits(height) },
    printBedSize: mm(CONSTRAINTS.PRINT_BED_MM_DEFAULT),
    gridUnitMm: mm(42),
    heightUnitMm: mm(7),
    categories: [
      { id: generateCategoryId(), name: 'Coral', color: '#f87171' },
      { id: generateCategoryId(), name: 'Sky', color: '#38bdf8' },
      { id: generateCategoryId(), name: 'Green', color: '#4ade80' },
      { id: generateCategoryId(), name: 'Cloud', color: '#e2e8f0' },
      { id: generateCategoryId(), name: 'Charcoal', color: '#334155' },
    ],
    layers: [{ id: generateLayerId(), name: 'Layer 1', height: heightUnits(3) }],
    bins: [],
  };
}

function withoutIds({ folderId, ...layout }: Layout): unknown {
  return {
    ...layout,
    folderId: folderId ?? null,
    categories: layout.categories.map(({ id: _id, ...category }) => category),
    layers: layout.layers.map(({ id: _id, ...layer }) => layer),
  };
}

/** Whether nobody has changed `layout` since the app made it, on a screen of any width. */
export function isUntouchedStartingLayout(layout: Layout): boolean {
  return [0, BREAKPOINTS.LG].some((viewportWidth) =>
    sameJson(withoutIds(layout), withoutIds(createStartingLayout(viewportWidth)))
  );
}
