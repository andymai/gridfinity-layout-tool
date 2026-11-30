import type { ToolUnits } from '@/shared/types/toolSet';
import type { HexKeyDims } from './hexKeyOutline';
import combinationWrenchTable from './tables/combinationWrench.json';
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

/** Translation keys for what a family's sets and parts are called. */
export interface ToolFamilyText {
  readonly name: string;
  /** Takes `{size}`. */
  readonly pocket: Readonly<Record<ToolUnits, string>>;
  /** Takes `{from}` and `{to}`. */
  readonly group: Readonly<Record<ToolUnits, string>>;
  readonly noChannel: string;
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

export type ToolFamily = WrenchFamily | HexKeyFamily;

const wrenchTable = combinationWrenchTable as WrenchTable;

export const TOOL_FAMILIES: {
  readonly combinationWrench: WrenchFamily;
  readonly hexKey: HexKeyFamily;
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
};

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
