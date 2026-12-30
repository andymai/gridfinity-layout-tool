import { migrateParams, STORED_DESIGN } from '@/features/bin-designer/constants/paramMigration';
import type { BinParams } from '@/features/bin-designer/types';
import { withCompleteParts } from '@/features/bin-designer/utils/completeParts';
import { withStoredTypes } from '@/features/bin-designer/utils/importedSettings';

export const migrateStoredParams = (params: Partial<BinParams>): BinParams =>
  migrateParams(withCompleteParts({ ...withStoredTypes(params) }), STORED_DESIGN);
