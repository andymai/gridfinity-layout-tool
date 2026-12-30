import type { DesignId } from '@/core/types';
import type { SavedDesign } from '@/features/bin-designer/types';
import { migrateStoredParams } from '@/features/bin-designer/utils/storedParams';
import { sameJson } from '@/shared/utils/stableJson';

export type StoredBase = Pick<SavedDesign, 'params' | 'overrides'> &
  Partial<Pick<SavedDesign, 'exportFileNameConfig'>>;

const bases = new Map<DesignId, StoredBase>();

export function noteStoredBase(design: StoredBase & Pick<SavedDesign, 'id'>): void {
  const { id, params, overrides, exportFileNameConfig } = design;
  if (!params) bases.delete(id);
  else bases.set(id, { params: migrateStoredParams(params), overrides, exportFileNameConfig });
}

export const storedBaseOf = (id: DesignId): StoredBase | undefined => bases.get(id);

export const forgetStoredBases = (): void => bases.clear();

export const isSameBase = (a: StoredBase, b: StoredBase): boolean =>
  sameJson(a.params, b.params) && sameJson(a.overrides, b.overrides);
