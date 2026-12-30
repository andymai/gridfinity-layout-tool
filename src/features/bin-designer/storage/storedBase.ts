import type { SavedDesign } from '@/features/bin-designer/types';
import { migrateStoredParams } from '@/features/bin-designer/utils/storedParams';
import { sameJson } from '@/shared/utils/stableJson';

type StoredBase = Pick<SavedDesign, 'params' | 'overrides'>;

const bases = new Map<string, StoredBase>();

export function noteStoredBase({ id, params, overrides }: SavedDesign): void {
  if (params) bases.set(id, { params: migrateStoredParams(params), overrides });
  else bases.delete(id);
}

export const storedBaseOf = (id: string): StoredBase | undefined => bases.get(id);

export const forgetStoredBases = (): void => bases.clear();

export const isSameBase = (a: StoredBase, b: StoredBase): boolean =>
  sameJson(a.params, b.params) && sameJson(a.overrides, b.overrides);
