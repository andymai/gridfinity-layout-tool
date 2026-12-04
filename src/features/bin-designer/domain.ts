import { DEFAULT_PRINT_SETTINGS } from '@/shared/printSettings';
import { assembledHeight } from '@/shared/printSettings/assembledHeight';
import type { PrintSettings } from '@/shared/printSettings';
import { prepareDesignChanges } from '@/agent/changes/designChanges';
import type { PreparedDesign } from '@/agent/changes/designChanges';
import { DEFAULT_BIN_PARAMS } from './constants/defaults';
import { migrateParams } from './constants/paramMigration';
import type { BinParams } from './types';
import { designRules } from './utils/designRules';
import { linkedParams } from './utils/linkedParams';
import { validateImportedBinParams } from './utils/importedParams';
import type { Translate } from './utils/importedParams';
import { estimatePrint } from './utils/printEstimates';
import type { PrintEstimate } from './utils/printEstimates';

export type { PrintEstimate } from './utils/printEstimates';

/**
 * The React-free entry of this feature for the agent tools, which run in a
 * Vercel function. The print estimate of a standard bin, the designer's
 * defaults at a given size, as the bin designer computes it.
 */
export function estimateStandardBin(
  size: { readonly width: number; readonly depth: number; readonly height: number },
  printSettings: Partial<PrintSettings> = {}
): PrintEstimate {
  return estimatePrint(
    { ...DEFAULT_BIN_PARAMS, width: size.width, depth: size.depth, height: size.height },
    { ...DEFAULT_PRINT_SETTINGS, ...printSettings }
  );
}

export type { PreparedDesign } from '@/agent/changes/designChanges';

type Settings = Record<string, unknown>;

// The app words the import errors through its locale files, which the server
// does not load. They name a structure fault that a setting change cannot
// make, so the key's last part is enough for the rare case.
const plain: Translate = (key, vars) =>
  `${key.split('.').pop() ?? key}${vars ? ` ${JSON.stringify(vars)}` : ''}`;

const RULES = designRules({
  defaults: () => ({ ...DEFAULT_BIN_PARAMS }),
  t: plain,
});

/**
 * Runs setting changes on a design, or on the designer defaults when `base`
 * is null, with the checks that the bin designer runs on an Ask AI change.
 */
export function prepareBinDesign(base: Settings | null, input: unknown): PreparedDesign {
  return prepareDesignChanges(base, input, RULES);
}

export function binDesignDefaults(): Settings {
  return RULES.migrate(RULES.defaults());
}

/**
 * The size that a design takes in a drawer, in mm. Width and depth are the
 * grid footprint, which the designer's size line shows. The height is how tall
 * the bin stands with its raised walls, stacking lip and lid, on no baseplate.
 */
export function binDesignSizeMm(settings: Settings): {
  widthMm: number;
  depthMm: number;
  heightMm: number;
} {
  const params = settings as unknown as BinParams;
  return {
    widthMm: params.width * params.gridUnitMm,
    depthMm: params.depth * (params.gridUnitMmY ?? params.gridUnitMm),
    heightMm: assembledHeight(params).totalMm,
  };
}

/**
 * The design in a design file, as the designer loads it: checked, migrated
 * and inside the designer's ranges. Null for a file that the designer refuses.
 */
export function readDesignFile(json: string): { name: string; params: Settings } | null {
  let file: unknown;
  try {
    file = JSON.parse(json);
  } catch {
    return null;
  }
  if (typeof file !== 'object' || file === null) return null;
  const { type, version, name, params } = file as Record<string, unknown>;
  if (type !== 'gridfinity-bin-design' || typeof name !== 'string' || name.trim() === '') {
    return null;
  }
  if (typeof version !== 'string' || version === '') return null;
  if (!validateImportedBinParams(params, plain).valid) return null;
  let migrated: BinParams;
  try {
    migrated = migrateParams(params as Partial<BinParams>);
  } catch {
    return null;
  }
  const linked = linkedParams(migrated);
  if (linked === null || RULES.limits(linked as unknown as Settings) !== null) return null;
  return { name: name.trim().slice(0, 64), params: linked as unknown as Settings };
}
