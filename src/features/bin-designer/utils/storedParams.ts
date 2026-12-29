import { migrateParams } from '@/features/bin-designer/constants/paramMigration';
import type { BinParams } from '@/features/bin-designer/types';
import { withImportedTypes } from '@/features/bin-designer/utils/importedSettings';

export const migrateStoredParams = (params: Partial<BinParams>): BinParams =>
  migrateParams(withImportedTypes(params));
