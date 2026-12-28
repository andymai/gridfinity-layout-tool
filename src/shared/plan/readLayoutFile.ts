import { migrateBaseplateParams } from '@/core/baseplateDefaults';
import { validateImport } from '@/shared/utils/validationImport';
import type { ImportValidationResult } from '@/shared/utils/validationImport';

/** A layout file as the app has it after `importLayout`, for the server code, which has no layout store. */
export function readLayoutFile(raw: unknown): ImportValidationResult {
  const checked = validateImport(raw);
  if (!checked.valid || !checked.layout.baseplateParams) return checked;
  const baseplateParams = migrateBaseplateParams(checked.layout.baseplateParams);
  return { ...checked, layout: { ...checked.layout, baseplateParams } };
}
