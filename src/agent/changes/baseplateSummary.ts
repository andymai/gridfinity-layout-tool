import { migrateBaseplateParams } from '@/core/baseplateDefaults';
import type { Layout } from '@/core/types';
import { effectiveGridUnitMmY } from '@/core/types';
import { plateFootprint } from '@/shared/utils/outlineFrame';
import type { MyBaseplateData } from '../contract/designReader';
import { clip, settingsOf } from './designSummary';
import { gridShiftOf } from './layoutSummary';

export function summarizeBaseplate(layout: Layout): MyBaseplateData {
  const measured = layout.drawer.measuredMm;
  const stored = migrateBaseplateParams(layout.baseplateParams);
  const { settings, cut } = settingsOf(stored);
  const pitchY = effectiveGridUnitMmY(layout);
  const { grid, plateMm } = plateFootprint(layout.drawer, stored, layout.gridUnitMm, pitchY);
  return {
    layout: clip(layout.name, 64),
    grid,
    pitchMm: { x: layout.gridUnitMm, y: pitchY },
    ...(measured ? { drawerMm: { width: measured.width, depth: measured.depth } } : {}),
    printBedMm: { width: layout.printBedSize, depth: layout.printBedDepth ?? layout.printBedSize },
    plateMm: { width: plateMm.widthMm, depth: plateMm.depthMm },
    ...gridShiftOf(layout, stored),
    ...(layout.lowProfileBase === true ? { lowProfileBase: true as const } : {}),
    settings,
    cut,
  };
}
