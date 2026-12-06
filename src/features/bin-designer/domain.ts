import { CONSTRAINTS } from '@/core/constants';
import { err, ok } from '@/core/result';
import type { Result } from '@/core/result';
import { DEFAULT_PRINT_SETTINGS } from '@/shared/printSettings';
import { assembledHeight } from '@/shared/printSettings/assembledHeight';
import type { PrintSettings } from '@/shared/printSettings';
import { prepareDesignChanges } from '@/agent/changes/designChanges';
import type { PreparedDesign } from '@/agent/changes/designChanges';
import type { SettingDiff } from '@/agent/changes/settingsPatch';
import type { CheckFinding } from '@/agent/contract';
import { setLimitOnBed, TOOL_FAMILIES } from '@/shared/toolSets/catalog';
import { arrayInstanceCount } from '@/shared/utils/cutoutArray';
import type { ToolSetSpec } from '@/shared/types/toolSet';
import { DEFAULT_BIN_PARAMS } from './constants/defaults';
import { migrateParams } from './constants/paramMigration';
import type { BinParams } from './types';
import { binDrawingSvg } from './utils/binDrawing';
import type { BinDrawing } from './utils/binDrawing';
import { checkDesignOnBed } from './utils/designChecks';
import { designRules } from './utils/designRules';
import { linkedParams } from './utils/linkedParams';
import { pocketFindings } from './utils/pocketFindings';
import { toolSetStep } from './utils/toolSetStep';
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

// The server loads no locale file, so it holds the English names that the
// editor gives the parts of a set. A test keeps them equal to the locale.
export const TOOL_SET_PART_NAMES: Readonly<Record<string, string>> = {
  'binDesigner.toolSets.pocketNameMetric': '{size} mm wrench',
  'binDesigner.toolSets.pocketNameSae': '{size} in wrench',
  'binDesigner.toolSets.pocketNameHexKeyMetric': '{size} mm hex key',
  'binDesigner.toolSets.pocketNameHexKeySae': '{size} in hex key',
  'binDesigner.toolSets.fingerChannel': 'Finger channel',
};

export interface ToolSetOnDesign {
  readonly params: Settings;
  readonly setId: string;
  /** The settings that moved to make room for the set. */
  readonly room: readonly SettingDiff[];
  readonly pockets: number;
  readonly fingerChannel: boolean;
}

function freeSetId(design: BinParams): string {
  const taken = new Set([
    ...Object.keys(design.cutoutToolSets ?? {}),
    ...design.cutouts.flatMap((cutout) => [cutout.groupId, ...(cutout.parentGroups ?? [])]),
  ]);
  // The parts take the set id as the start of their ids, so no cutout may have that start.
  const free = (id: string): boolean =>
    !taken.has(id) && !design.cutouts.some((cutout) => cutout.id.startsWith(`${id}-`));
  let n = 1;
  while (!free(`toolset-${n}`)) n += 1;
  return `toolset-${n}`;
}

/**
 * The editor's Add a tool set on a design, with its resize: a set that needs
 * more room grows the bin through the design settings first. The ids come
 * from the design, so the same call gives the same design. The error is the
 * reason in English, for the caller of a tool.
 */
export function addToolSet(settings: Settings, spec: ToolSetSpec): Result<ToolSetOnDesign, string> {
  const design = settings as unknown as BinParams;
  if (!design.base.solid) {
    return err(
      'The design is not a solid bin after these settings, so its floor cuts no pockets. Set style to solid in the same set.'
    );
  }
  const setId = freeSetId(design);
  const place = (on: BinParams): ReturnType<typeof toolSetStep> => {
    let part = 0;
    return toolSetStep(on, spec, {
      setId,
      partId: () => `${setId}-${(part += 1)}`,
      names: {
        pocket: (size) =>
          (
            TOOL_SET_PART_NAMES[TOOL_FAMILIES[spec.family].text.pocket[spec.units]] ?? '{size}'
          ).replace('{size}', size),
        channel: TOOL_SET_PART_NAMES['binDesigner.toolSets.fingerChannel'] ?? '',
      },
      maxWidthMm: setLimitOnBed(CONSTRAINTS.PRINT_BED_MM_DEFAULT),
      halfGridMode: false,
    });
  };
  let step = place(design);
  let room: readonly SettingDiff[] = [];
  if (step.kind === 'grow') {
    const grown = prepareDesignChanges(
      settings,
      {
        summary: 'Room for the tool set',
        target: 'open',
        set: [
          ...(step.size
            ? [
                { path: 'width', value: step.size.width },
                { path: 'depth', value: step.size.depth },
              ]
            : []),
          ...(step.height === null ? [] : [{ path: 'height', value: step.height }]),
          // A fill held from the floor keeps its height in a taller bin, so its top is named to deepen it.
          ...(step.height !== null && step.fillHeld
            ? [{ path: 'cutoutConfig.topOffset', value: step.topOffset }]
            : []),
        ],
      },
      RULES
    );
    if (grown.kind !== 'preview') {
      const why = grown.data.outcome === 'refused' ? ` ${grown.data.reason}` : '';
      return err(`The set needs a larger bin, and the designer refused that size.${why}`);
    }
    room = grown.changes;
    step = place(grown.params as unknown as BinParams);
  }
  if (step.kind === 'empty') return err('The catalog has no outline for these sizes.');
  if (step.kind !== 'placed') {
    return err(
      'No bin size that the designer allows holds this set beside the other pockets. Give fewer sizes, or start from a design with no pockets.'
    );
  }
  const placed = step.params as unknown as Settings;
  const problem = RULES.check(placed) ?? RULES.limits(placed);
  if (problem !== null) return err(problem.reason);
  return ok({
    params: placed,
    setId,
    room,
    pockets: step.params.cutouts.filter(
      (cutout) =>
        cutout.toolSetPart?.startsWith('pocket:') === true &&
        cutout.parentGroups?.includes(setId) === true
    ).length,
    fingerChannel: spec.fingerChannel && !step.channelDropped,
  });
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

export type { BinDrawing } from './utils/binDrawing';

export function binDesignDrawing(settings: Settings): BinDrawing {
  return binDrawingSvg(settings as unknown as BinParams);
}

/**
 * The designer's checks of a design on a print bed, then the cutout editor's
 * checks of the pockets on a solid floor. A pocket of a 3D model whose file
 * is not in memory, as on a server, gives a finding that it is not checked.
 */
export function checkBinDesign(
  settings: Settings,
  bedWidthMm: number,
  bedDepthMm: number
): CheckFinding[] {
  const params = settings as unknown as BinParams;
  const copies = pocketCopies(params);
  return [
    ...checkDesignOnBed(params, bedWidthMm, bedDepthMm),
    ...(copies > POCKET_COPIES_CHECKED
      ? [{ code: 'pocketsTooMany' as const, severity: 'warning' as const, count: copies }]
      : pocketFindings(params)),
  ];
}

// A link is input from anyone, and the pair check grows with the square of the copies.
export const POCKET_COPIES_CHECKED = 400;

/** An upper bound of the copies that the pocket checks place: a group repeats each member. */
function pocketCopies(params: BinParams): number {
  if (!params.base.solid) return 0;
  const groups = new Map<string, { members: number; repeat: number }>();
  let copies = 0;
  for (const cutout of params.cutouts) {
    if (cutout.hidden === true) continue;
    const repeat = cutout.array ? arrayInstanceCount(cutout.array) : 1;
    if (cutout.groupId === null) {
      copies += repeat;
      continue;
    }
    const group = groups.get(cutout.groupId) ?? { members: 0, repeat: 1 };
    groups.set(cutout.groupId, {
      members: group.members + 1,
      repeat: Math.max(group.repeat, repeat),
    });
  }
  for (const group of groups.values()) copies += group.members * group.repeat;
  return copies;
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
