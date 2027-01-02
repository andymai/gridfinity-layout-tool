import type {
  DriveSize,
  DriveSocketLength,
  DriveSocketSpec,
  PlainToolSetSpec,
  ToolUnits,
} from '@/shared/types/toolSet';
import type { HexKeyDims } from './hexKeyOutline';
import combinationWrenchTable from './tables/combinationWrench.json';
import driveSocketTable from '@/shared/toolSets/tables/driveSocket.json';
import hexKeyTable from './tables/hexKey.json';

/** One size from a family's table. A table lists its sizes smallest first. */
export interface SizeEntry {
  readonly key: string;
}

/** One wrench size from a family's table, in mm. */
export interface WrenchSizeEntry extends SizeEntry {
  /** Jaw opening, which orders the sizes. */
  readonly jawMm: number;
  readonly lengthMm: number;
  /** The shortest surveyed length; the pocket holds every length between. */
  readonly minLengthMm?: number;
  readonly openWidthMm: number;
  readonly boxWidthMm: number;
  readonly openThicknessMm: number;
  /** The box end's height lying flat, its 15° crank included. */
  readonly boxHeightMm: number;
  readonly shankWidthMm: number;
}

export interface WrenchTable {
  readonly jawAngleDeg: number;
  readonly metric: readonly WrenchSizeEntry[];
  readonly sae: readonly WrenchSizeEntry[];
}

/** One hex key size from a family's table, in mm. */
export interface HexKeySizeEntry extends SizeEntry, HexKeyDims {}

export interface HexKeyTable {
  readonly metric: readonly HexKeySizeEntry[];
  readonly sae: readonly HexKeySizeEntry[];
}

/** One size of a tool that stands in a round hole. */
export interface RoundSizeEntry extends SizeEntry {
  readonly diameterMm: number;
}

export interface RoundTable {
  readonly metric: readonly RoundSizeEntry[];
  readonly sae: readonly RoundSizeEntry[];
}

/** Translation keys for what a family's sets and parts are called. */
export interface ToolFamilyText {
  readonly name: string;
  /** Takes `{size}`. */
  readonly pocket: Readonly<Record<ToolUnits, string>>;
  /** Takes `{from}` and `{to}`. */
  readonly group: Readonly<Record<ToolUnits, string>>;
  /** Why the finger channel is missing, for a family that can have one. */
  readonly noChannel?: string;
  /** What the table's sizes fit, when that needs saying. */
  readonly note?: string;
}

interface FamilyBase<Table> {
  readonly table: Table;
  /** Common store sets, as size keys, offered as one-click picks. The first is the default. */
  readonly presets: Readonly<Record<ToolUnits, readonly (readonly string[])[]>>;
  readonly text: ToolFamilyText;
}

export interface WrenchFamily extends FamilyBase<WrenchTable> {
  readonly id: 'combinationWrench';
}

export interface HexKeyFamily extends FamilyBase<HexKeyTable> {
  readonly id: 'hexKey';
}

/** Tools that stand upright, each in a round hole. */
export interface RoundFamily extends FamilyBase<RoundTable> {
  readonly id: 'roundCell' | 'drillBit';
  readonly holeDepthMm: number;
}

export interface DriveSocketFamily extends FamilyBase<RoundTable> {
  readonly id: 'driveSocket';
  readonly holeDepthMm: number;
}

export type UprightFamily = RoundFamily | DriveSocketFamily;
export type ToolFamily = WrenchFamily | HexKeyFamily | UprightFamily;

export function standsUpright(family: ToolFamily): family is UprightFamily {
  return family.id === 'roundCell' || family.id === 'drillBit' || family.id === 'driveSocket';
}

const wrenchTable = combinationWrenchTable as WrenchTable;

/** The largest diameters that IEC 60086-2 allows, as the docs page on choosing a bin gives them. */
const CELLS: readonly RoundSizeEntry[] = [
  { key: 'AAA', diameterMm: 10.5 },
  { key: 'AA', diameterMm: 14.5 },
  { key: 'C', diameterMm: 26.2 },
  { key: 'D', diameterMm: 34.2 },
];

const STARTER_CELLS = ['AAA', 'AA'].flatMap((key) => Array.from({ length: 8 }, () => key));

/** `count` sizes from `first` on, each one step larger. */
const steps = (first: number, count: number): number[] =>
  Array.from({ length: count }, (_, i) => first + i);

const inchKey = (n: number, of = 64): string =>
  n % 2 === 0 ? inchKey(n / 2, of / 2) : `${n}/${of}`;

const DRILL_BITS: RoundTable = {
  metric: steps(2, 25).map((halves) => ({ key: String(halves / 2), diameterMm: halves / 2 })),
  sae: steps(4, 29).map((n) => ({
    key: inchKey(n),
    diameterMm: Math.round((n * 2540) / 64) / 100,
  })),
};

const keysOf = (entries: readonly SizeEntry[], count: number): string[] =>
  entries.slice(0, count).map((entry) => entry.key);

export const TOOL_FAMILIES: {
  readonly combinationWrench: WrenchFamily;
  readonly hexKey: HexKeyFamily;
  readonly roundCell: RoundFamily;
  readonly drillBit: RoundFamily;
} = {
  combinationWrench: {
    id: 'combinationWrench',
    table: wrenchTable,
    text: {
      name: 'binDesigner.toolSets.family.combinationWrench',
      pocket: {
        metric: 'binDesigner.toolSets.pocketNameMetric',
        sae: 'binDesigner.toolSets.pocketNameSae',
      },
      group: {
        metric: 'binDesigner.toolSets.groupNameMetric',
        sae: 'binDesigner.toolSets.groupNameSae',
      },
      noChannel: 'binDesigner.toolSets.noChannel',
    },
    presets: {
      metric: [
        ['8', '10', '12', '13', '14', '17', '19'],
        ['8', '9', '10', '11', '12', '13', '14', '15', '16', '17', '18', '19'],
        [
          '6',
          '7',
          '8',
          '9',
          '10',
          '11',
          '12',
          '13',
          '14',
          '15',
          '16',
          '17',
          '18',
          '19',
          '21',
          '22',
          '24',
        ],
      ],
      sae: [
        ['3/8', '7/16', '1/2', '9/16', '5/8', '11/16', '3/4'],
        ['1/4', '5/16', '3/8', '7/16', '1/2', '9/16', '5/8', '11/16', '3/4', '13/16', '7/8'],
      ],
    },
  },
  hexKey: {
    id: 'hexKey',
    table: hexKeyTable,
    text: {
      name: 'binDesigner.toolSets.family.hexKey',
      pocket: {
        metric: 'binDesigner.toolSets.pocketNameHexKeyMetric',
        sae: 'binDesigner.toolSets.pocketNameHexKeySae',
      },
      group: {
        metric: 'binDesigner.toolSets.groupNameHexKeyMetric',
        sae: 'binDesigner.toolSets.groupNameHexKeySae',
      },
      noChannel: 'binDesigner.toolSets.noChannelHexKey',
      note: 'binDesigner.toolSets.hexKeyNote',
    },
    presets: {
      metric: [
        ['1.5', '2', '2.5', '3', '4', '5', '6', '8', '10'],
        ['1.5', '2', '2.5', '3', '4', '5', '6'],
        ['1.5', '2', '2.5', '3', '4', '5', '6', '8', '10', '12', '14'],
      ],
      sae: [
        ['1/16', '5/64', '3/32', '1/8', '5/32', '3/16', '7/32', '1/4', '5/16', '3/8'],
        [
          '0.050',
          '1/16',
          '5/64',
          '3/32',
          '7/64',
          '1/8',
          '9/64',
          '5/32',
          '3/16',
          '7/32',
          '1/4',
          '5/16',
          '3/8',
        ],
      ],
    },
  },
  roundCell: {
    id: 'roundCell',
    table: { metric: CELLS, sae: CELLS },
    holeDepthMm: 25,
    text: {
      name: 'binDesigner.toolSets.family.roundCell',
      pocket: {
        metric: 'binDesigner.toolSets.pocketNameCell',
        sae: 'binDesigner.toolSets.pocketNameCell',
      },
      group: {
        metric: 'binDesigner.toolSets.family.roundCell',
        sae: 'binDesigner.toolSets.family.roundCell',
      },
    },
    presets: { metric: [STARTER_CELLS], sae: [STARTER_CELLS] },
  },
  drillBit: {
    id: 'drillBit',
    table: DRILL_BITS,
    holeDepthMm: 20,
    text: {
      name: 'binDesigner.toolSets.family.drillBit',
      pocket: {
        metric: 'binDesigner.toolSets.pocketNameDrillMetric',
        sae: 'binDesigner.toolSets.pocketNameDrillSae',
      },
      group: {
        metric: 'binDesigner.toolSets.groupNameDrillMetric',
        sae: 'binDesigner.toolSets.groupNameDrillSae',
      },
    },
    presets: {
      metric: [keysOf(DRILL_BITS.metric, 19), keysOf(DRILL_BITS.metric, 25)],
      sae: [keysOf(DRILL_BITS.sae, 13), keysOf(DRILL_BITS.sae, 21), keysOf(DRILL_BITS.sae, 29)],
    },
  },
};

const DRIVE_SOCKET_DEPTH_MM: Record<DriveSize, Record<DriveSocketLength, number>> = {
  '1/4': { standard: 12, deep: 20 },
  '3/8': { standard: 15, deep: 25 },
  '1/2': { standard: 18, deep: 30 },
};

const between = (entries: readonly SizeEntry[], from: string, to: string): string[] => {
  const keys = entries.map((entry) => entry.key);
  return keys.slice(keys.indexOf(from), keys.indexOf(to) + 1);
};

const { drives: SOCKETS } = driveSocketTable;

const DRIVE_SOCKET_PRESETS: Record<DriveSize, DriveSocketFamily['presets']> = {
  '1/4': {
    metric: [between(SOCKETS['1/4'].metric, '5', '13'), between(SOCKETS['1/4'].metric, '4', '14')],
    sae: [between(SOCKETS['1/4'].sae, '3/16', '9/16')],
  },
  '3/8': {
    metric: [between(SOCKETS['3/8'].metric, '10', '19'), between(SOCKETS['3/8'].metric, '8', '19')],
    sae: [between(SOCKETS['3/8'].sae, '1/4', '7/8')],
  },
  '1/2': {
    metric: [between(SOCKETS['1/2'].metric, '10', '24')],
    sae: [between(SOCKETS['1/2'].sae, '3/8', '1')],
  },
};

const inBothUnits = (key: string): Record<ToolUnits, string> => ({ metric: key, sae: key });

const DRIVE_SOCKET_TEXT: DriveSocketFamily['text'] = {
  name: 'binDesigner.toolSets.family.driveSocket',
  pocket: inBothUnits('binDesigner.toolSets.pocketNameDriveSocket'),
  group: inBothUnits('binDesigner.toolSets.groupNameDriveSocket'),
};

type FamilyChoice =
  | Pick<PlainToolSetSpec, 'family'>
  | Pick<DriveSocketSpec, 'family' | 'drive' | 'length'>;

export function familyOf(spec: FamilyChoice): ToolFamily {
  if (spec.family !== 'driveSocket') return TOOL_FAMILIES[spec.family];
  return {
    id: 'driveSocket',
    table: SOCKETS[spec.drive],
    presets: DRIVE_SOCKET_PRESETS[spec.drive],
    holeDepthMm: DRIVE_SOCKET_DEPTH_MM[spec.drive][spec.length],
    text: DRIVE_SOCKET_TEXT,
  };
}

/** The table's entries for `keys`, smallest first. */
export function sizeEntries(
  family: WrenchFamily,
  units: ToolUnits,
  keys: readonly string[]
): WrenchSizeEntry[];
export function sizeEntries(
  family: HexKeyFamily,
  units: ToolUnits,
  keys: readonly string[]
): HexKeySizeEntry[];
export function sizeEntries(
  family: UprightFamily,
  units: ToolUnits,
  keys: readonly string[]
): RoundSizeEntry[];
export function sizeEntries(
  family: ToolFamily,
  units: ToolUnits,
  keys: readonly string[]
): SizeEntry[];
export function sizeEntries(
  family: ToolFamily,
  units: ToolUnits,
  keys: readonly string[]
): SizeEntry[] {
  const wanted = new Set(keys);
  const table: readonly SizeEntry[] = family.table[units];
  return table.filter((entry) => wanted.has(entry.key));
}

/**
 * How much narrower than the print bed a set must be: the bin's walls and
 * tolerance plus the margin kept around the set.
 */
const BED_ALLOWANCE_MM = 10;

export function setLimitOnBed(bedMm: number): number {
  return bedMm - BED_ALLOWANCE_MM;
}
