/**
 * Which panel groups hold something changed from the defaults.
 *
 * Drives the dot on a scroll view's group header and on a rail item, so a
 * collapsed group or a closed page still says where the edits are.
 */

import { DEFAULT_BIN_PARAMS } from '@/features/bin-designer/constants';
import type { BinParams, DesignerCategory } from '@/features/bin-designer/types';
import { designerPanelGroupOf } from '@/shared/utils/designerPanelGroup';

import { fieldModified, paramFieldModified } from './paramFieldModified';

export type PanelGroup = Exclude<DesignerCategory, 'selection'>;

function bothKeys(a: object, b: object): Set<string> {
  return new Set([...Object.keys(a), ...Object.keys(b)]);
}

export function modifiedGroups(params: BinParams): Record<PanelGroup, boolean> {
  const modified: Record<PanelGroup, boolean> = {
    shape: false,
    top: false,
    interior: false,
    base: false,
    text: false,
    appearance: false,
  };

  // Both sides, so an optional field the defaults omit (`cellMask`) still
  // counts once a design carries it.
  for (const key of bothKeys(DEFAULT_BIN_PARAMS, params)) {
    if (key === 'base') {
      if (!paramFieldModified(params, key)) continue;
      const current = params.base as unknown as Record<string, unknown>;
      const defaults = DEFAULT_BIN_PARAMS.base as unknown as Record<string, unknown>;
      for (const field of bothKeys(defaults, current)) {
        if (fieldModified(current, defaults, field)) {
          modified[designerPanelGroupOf(`base.${field}`)] = true;
        }
      }
      continue;
    }
    if (paramFieldModified(params, key)) {
      modified[designerPanelGroupOf(key)] = true;
    }
  }

  return modified;
}
