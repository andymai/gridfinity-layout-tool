import type { DesignRules } from '@/agent/reader/designChanges';
import { isErr, isOk } from '@/core/result';
import { migrateParams } from '@/features/bin-designer/constants/paramMigration';
import type { BinParams } from '@/features/bin-designer/types';
import { TEXT_MAX_LENGTH } from '@/features/bin-designer/types/text';
import { validateCompartmentGrid } from '@/features/bin-designer/utils/compartments';
import { validateImportedBinParams } from '@/features/bin-designer/utils/designJson';
import {
  paramsAfterSet,
  regridCompartments,
  withStoreSyncs,
} from '@/features/bin-designer/utils/paramWrite';
import {
  validateBinParams,
  validateCompartmentSizes,
} from '@/features/bin-designer/utils/validation';
import type { TFunction } from '@/i18n';
import { validateMask } from '@/shared/utils/cellMask';

type Settings = Record<string, unknown>;
type Problem = { readonly path: string | null; readonly reason: string } | null;

const asParams = (settings: Settings): BinParams => settings as unknown as BinParams;

/** The first list of texts that holds one past the length that cloud sync takes. */
function longTexts(params: BinParams): string | null {
  const lists: readonly (readonly [string, readonly unknown[] | undefined])[] = [
    ['compartments.compartmentTexts', params.compartments.compartmentTexts],
    ['label.rowTexts', params.label.rowTexts],
  ];
  const long = lists.find(([, texts]) =>
    texts?.some((text) => typeof text === 'string' && text.length > TEXT_MAX_LENGTH)
  );
  return long?.[0] ?? null;
}

function checkDesign(params: BinParams, t: TFunction): Problem {
  const imported = validateImportedBinParams(params, t);
  if (!imported.valid) return { path: null, reason: imported.errors.join(' ') };
  const ranged = validateBinParams(params);
  if (!isOk(ranged)) return { path: ranged.error.field ?? null, reason: ranged.error.message };
  const grid = params.compartments;
  const sizes = validateCompartmentSizes(
    params.width,
    params.depth,
    params.wallThickness,
    grid.cols,
    grid.rows,
    grid.thickness,
    params.gridUnitMm,
    params.gridUnitMmY
  );
  if (isErr(sizes)) return { path: 'compartments', reason: sizes.error.message };
  if (validateCompartmentGrid(grid).length > 0) {
    return {
      path: 'compartments',
      reason: 'Each compartment must be one connected group of cells.',
    };
  }
  if (params.cellMask && validateMask(params.cellMask) !== null) {
    return { path: 'cellMask', reason: 'The custom shape must be one connected outline.' };
  }
  const texts = longTexts(params);
  return texts === null
    ? null
    : { path: texts, reason: `Each text here holds at most ${TEXT_MAX_LENGTH} characters.` };
}

/** A new number of columns or rows builds a fresh grid, as the grid buttons do. */
function withGrid(params: BinParams, patch: Partial<BinParams>): Partial<BinParams> {
  const next = patch.compartments;
  const now = params.compartments;
  if (next === undefined || (next.cols === now.cols && next.rows === now.rows)) return patch;
  const { compartments } = regridCompartments(
    {
      ...next,
      cols: now.cols,
      rows: now.rows,
      cells: now.cells,
      compartmentTexts: now.compartmentTexts,
    },
    next.cols,
    next.rows
  );
  return { ...patch, compartments };
}

/**
 * The bin designer's own rules for a design change: its migration, its
 * checks with the limits that cloud sync holds, and its write with the
 * syncs that every store write runs. The app and the answer eval share them.
 */
export function designRules(options: {
  readonly defaults: () => Settings;
  /** Words the designer's errors in English, which the model reads. */
  readonly t: TFunction;
}): DesignRules {
  return {
    migrate: (params) => migrateParams(params) as unknown as Settings,
    check: (params) => checkDesign(asParams(params), options.t),
    defaults: options.defaults,
    write: (params, patch) => {
      const base = asParams(params);
      const written = paramsAfterSet(base, withGrid(base, patch));
      return withStoreSyncs(written) as unknown as Settings;
    },
  };
}
