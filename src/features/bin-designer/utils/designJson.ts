/**
 * Bin Design JSON export, import, and validation utilities.
 *
 * Provides functions for serializing bin designs to JSON format,
 * downloading designs as files, and parsing/validating imported JSON.
 */

import type { BinParams } from '../types';
import type { TFunction } from '@/i18n';
import { err, isErr, OK, storageNotSaved } from '@/core/result';
import type { Result, StorageMeshMissingError, StorageNotSavedError } from '@/core/result';
import { migrateParams } from '../constants/paramMigration';
import { DEFAULT_BIN_PARAMS } from '@/features/bin-designer/constants/defaults';
import { withoutWrongTypes } from '@/features/bin-designer/constants/paramMigrationHelpers';
import { STORED_AS_IS } from '@/features/bin-designer/constants/paramMigrationKeys';
import { validateImportedBinParams } from './importedParams';
import { withoutLowProfileBase } from '@/shared/generation/lowProfileBase';
import { inlineParamsMeshes } from '@/shared/generation/meshRefs';
import { sanitizeFileName } from './fileNaming';
import { deliverExport } from '@/shared/exportDestination/deliverExport';
import { primeExportFolder } from '@/shared/exportDestination/exportFolder';

const STORED_AS_IS_KEYS: ReadonlySet<string> = new Set(STORED_AS_IS);
const STORED_AS_IS_NUMBERS = { gridUnitMmY: 0, nozzleSizeMm: 0 };

/**
 * Design JSON export schema.
 */
interface DesignExportData {
  readonly type: 'gridfinity-bin-design';
  readonly version: string;
  readonly name: string;
  readonly params: BinParams;
  readonly _meta: {
    readonly exportedFrom: string;
    readonly exportedAt: string;
  };
}

/**
 * Export bin design as JSON string.
 * Adds metadata for user reference (source URL, export time).
 *
 * @param name - Design name
 * @param params - Complete bin parameters
 * @returns JSON string with pretty formatting
 *
 * @example
 * ```ts
 * const json = exportDesignJSON('My Bin', params);
 * // {
 * //   "type": "gridfinity-bin-design",
 * //   "version": "1.0",
 * //   "name": "My Bin",
 * //   "params": { ... },
 * //   "_meta": { ... }
 * // }
 * ```
 */
export function exportDesignJSON(name: string, params: BinParams): string {
  const exportData: DesignExportData = {
    type: 'gridfinity-bin-design',
    version: '1.0',
    name,
    // A shared file carries standard feet; the importer's drawer decides.
    params: withoutLowProfileBase(params),
    _meta: {
      exportedFrom: 'https://gridfinitylayouttool.com',
      exportedAt: new Date().toISOString(),
    },
  };
  return JSON.stringify(exportData, null, 2);
}

/**
 * Save a bin design as a JSON file through the user's export destination.
 * Resolves once the file is saved locally (downloaded or written to the export
 * folder); an upload to the export URL carries on afterwards.
 *
 * The file is self-contained: mesh refs are written out as the inline assets
 * they name. Fails, saving nothing, when a mesh file is missing.
 *
 * @param name - Design name (used for filename)
 * @param params - Complete bin parameters
 *
 * @example
 * ```ts
 * await downloadDesignAsFile('My Bin', params);
 * // Downloads: my-bin.json
 * ```
 */
export async function downloadDesignAsFile(
  name: string,
  params: BinParams
): Promise<Result<void, StorageMeshMissingError | StorageNotSavedError>> {
  primeExportFolder();
  const inline = await inlineParamsMeshes(params);
  if (isErr(inline)) return inline;
  const json = exportDesignJSON(name, inline.value);
  const sanitized = sanitizeFileName(name);
  const filename = !sanitized || /^_+$/.test(sanitized) ? 'gridfinity-bin' : sanitized;
  const saved = await deliverExport(
    new Blob([json], { type: 'application/json' }),
    `${filename}.json`
  );
  return saved ? OK : err(storageNotSaved());
}

/**
 * Result of design JSON parsing.
 */
export interface ParseDesignResult {
  readonly design: { name: string; params: BinParams } | null;
  readonly errors: string[];
}

/**
 * Parse and validate bin design JSON.
 * Validates schema structure and bin parameters, then applies migration for backward compatibility.
 *
 * @param json - JSON string to parse
 * @param t - Translation function for localized error messages
 * @returns Parsed design with name and params, or null with error messages
 *
 * @example
 * ```ts
 * const result = parseDesignJSON(jsonString, t);
 * if (result.design) {
 *   loadDesign(result.design.name, result.design.params);
 * } else {
 *   showErrors(result.errors);
 * }
 * ```
 */
export function parseDesignJSON(json: string, t: TFunction): ParseDesignResult {
  const errors: string[] = [];

  // Parse JSON
  let parsed: unknown;
  try {
    parsed = JSON.parse(json);
  } catch (e) {
    return {
      design: null,
      errors: [t('binDesigner.designJson.error.invalidJson', { message: (e as Error).message })],
    };
  }

  // Validate top-level structure
  if (!parsed || typeof parsed !== 'object') {
    return {
      design: null,
      errors: [t('binDesigner.designJson.error.rootNotObject')],
    };
  }

  const data = parsed as Record<string, unknown>;

  // Validate type field
  if (data.type !== 'gridfinity-bin-design') {
    errors.push(t('binDesigner.designJson.error.invalidType', { got: String(data.type) }));
  }

  // Validate version field
  if (!data.version || typeof data.version !== 'string') {
    errors.push(t('binDesigner.designJson.error.missingVersion'));
  }

  // Validate name field
  if (!data.name || typeof data.name !== 'string') {
    errors.push(t('binDesigner.designJson.error.missingName'));
  }

  // Validate params field
  if (!data.params || typeof data.params !== 'object') {
    errors.push(t('binDesigner.designJson.error.missingParams'));
  } else {
    const paramsCheck = validateImportedBinParams(data.params, t);
    if (!paramsCheck.valid) {
      errors.push(...paramsCheck.errors);
    }
  }

  // Return errors if validation failed
  if (errors.length > 0) {
    return { design: null, errors };
  }

  let migratedParams: BinParams;
  try {
    migratedParams = migrateParams(
      withoutWrongTypes(
        data.params as Partial<BinParams>,
        DEFAULT_BIN_PARAMS,
        STORED_AS_IS_NUMBERS,
        STORED_AS_IS_KEYS
      )
    );
  } catch {
    return { design: null, errors: [t('binDesigner.designJson.error.missingParams')] };
  }

  return {
    design: {
      name: data.name as string,
      params: migratedParams,
    },
    errors: [],
  };
}
