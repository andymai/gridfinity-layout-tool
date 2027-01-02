/**
 * The server's tool set bounds are hand-copied from the client, since api/
 * cannot import src/ at runtime. A client bound changed without this file
 * makes a design that edits fine locally fail at sync or publish.
 */
import { isDeepStrictEqual } from 'node:util';
import { describe, expect, it } from 'vitest';

import { TOOL_SET_CONSTRAINTS, validateCutoutToolSets } from './toolSetValidation.js';
import { createValidators } from '../../scripts/schema/loadSchemas';
import MINIMAL from '../../docs/schemas/examples/bin-design-minimal.json';
import { DEFAULT_BIN_PARAMS } from '@/features/bin-designer/constants/defaults';
import { isStorable } from '@/features/bin-designer/utils/storableParams';
import type { BinParams } from '@/shared/types/bin';
import { expandLinkedSets } from '@/shared/toolSets/linkedSets';
import {
  DRIVE_SIZES,
  DRIVE_SOCKET_LENGTHS,
  TOOL_FAMILY_IDS,
  TOOL_SET_LIMITS,
  TOOL_SET_STYLES,
  TOOL_UNITS,
} from '@/shared/types/toolSet';
import {
  MAX_CUTOUT_TOOL_SETS,
  migrateCutoutToolSets,
} from '@/features/bin-designer/constants/paramMigrationToolSets';

describe('tool set bounds mirror the client', () => {
  it('enums and limits', () => {
    expect(TOOL_SET_CONSTRAINTS.FAMILIES).toEqual(TOOL_FAMILY_IDS);
    expect(TOOL_SET_CONSTRAINTS.UNITS).toEqual(TOOL_UNITS);
    expect(TOOL_SET_CONSTRAINTS.STYLES).toEqual(TOOL_SET_STYLES);
    expect(TOOL_SET_CONSTRAINTS.MAX_SIZES).toBe(TOOL_SET_LIMITS.maxSizes);
    expect(TOOL_SET_CONSTRAINTS.MAX_SIZE_KEY_LENGTH).toBe(TOOL_SET_LIMITS.maxSizeKeyLength);
    expect(TOOL_SET_CONSTRAINTS.MAX_PART_LENGTH).toBe(TOOL_SET_LIMITS.maxPartLength);
    expect(TOOL_SET_CONSTRAINTS.MIN_CLEARANCE_MM).toBe(TOOL_SET_LIMITS.clearanceMm.min);
    expect(TOOL_SET_CONSTRAINTS.MAX_CLEARANCE_MM).toBe(TOOL_SET_LIMITS.clearanceMm.max);
    expect(TOOL_SET_CONSTRAINTS.MIN_LABEL_MM).toBe(TOOL_SET_LIMITS.labelSizeMm.min);
    expect(TOOL_SET_CONSTRAINTS.MAX_LABEL_MM).toBe(TOOL_SET_LIMITS.labelSizeMm.max);
    expect(TOOL_SET_CONSTRAINTS.MIN_DIAMETER_MM).toBe(TOOL_SET_LIMITS.diameterMm.min);
    expect(TOOL_SET_CONSTRAINTS.MAX_DIAMETER_MM).toBe(TOOL_SET_LIMITS.diameterMm.max);
    expect(TOOL_SET_CONSTRAINTS.MAX_SETS).toBe(MAX_CUTOUT_TOOL_SETS);
    expect(TOOL_SET_CONSTRAINTS.DRIVES).toEqual(DRIVE_SIZES);
    expect(TOOL_SET_CONSTRAINTS.LENGTHS).toEqual(DRIVE_SOCKET_LENGTHS);
  });
});

describe('the server, the migration, the schema and a design link agree on a recipe', () => {
  const { binParams } = createValidators();
  const plain = {
    family: 'combinationWrench',
    units: 'metric',
    sizes: ['10', '13'],
    style: 'flat',
    clearanceMm: 0.4,
    labelSizeMm: 5,
    fingerChannel: false,
  };
  const socket = { ...plain, family: 'driveSocket', drive: '3/8', length: 'standard' };
  const place = { at: 0, dx: 0, dy: 0, z: null, bed: null };
  const linked = { id: 'S', ...place, pocket: '{size}', channel: '', ids: null };

  it.each([
    ['a wrench set', plain, true],
    ['a hex key set', { ...plain, family: 'hexKey' }, true],
    ['a battery set', { ...plain, family: 'roundCell', sizes: ['AA', 'AA'] }, true],
    ['a drill bit set', { ...plain, family: 'drillBit' }, true],
    ...DRIVE_SIZES.flatMap((drive) =>
      DRIVE_SOCKET_LENGTHS.map(
        (length) => [`a ${drive} ${length} socket set`, { ...socket, drive, length }, true] as const
      )
    ),
    ['a socket set with no drive or length', { ...plain, family: 'driveSocket' }, false],
    ['a socket set with an unknown drive', { ...socket, drive: '3/4' }, false],
    ['a socket set with an unknown length', { ...socket, length: 'impact' }, false],
    ['a wrench set with a drive', { ...plain, drive: '3/8' }, false],
    ['a drill bit set with a length', { ...plain, family: 'drillBit', length: 'deep' }, false],
    ['a socket set with a measured width', { ...socket, diametersMm: { '13': 20.2 } }, true],
    ['the narrowest and widest', { ...socket, diametersMm: { '10': 5, '13': 60 } }, true],
    ['a width past the widest', { ...socket, diametersMm: { '13': 60.1 } }, false],
    ['a width that is not a number', { ...socket, diametersMm: { '13': '20' } }, false],
    ['widths that are not an object', { ...socket, diametersMm: [20.2] }, false],
    ['a wrench set with a measured width', { ...plain, diametersMm: { '13': 20.2 } }, false],
  ] as const)('%s', (_name, recipe, accepted) => {
    const sets = { S: recipe };
    const kept = migrateCutoutToolSets(sets, new Set(['S']));
    const verdicts = {
      server: validateCutoutToolSets(sets) === null,
      migration: isDeepStrictEqual(kept, sets),
      schema: binParams({ ...MINIMAL.params, cutoutToolSets: sets }),
      store: isStorable({ ...DEFAULT_BIN_PARAMS, cutoutToolSets: sets } as unknown as BinParams),
      link: expandLinkedSets({ cutoutToolSets: sets }, [linked]) !== null,
    };
    expect(Object.entries(verdicts).filter(([, verdict]) => verdict !== accepted)).toEqual([]);
  });

  it.each([
    ['a size that is not in the set', { '13': 20.2, '15': 24 }],
    ['a width under the narrowest', { '13': 20.2, '10': 4.9 }],
  ])('the server and a design link refuse %s, and the migration drops it', (_name, diametersMm) => {
    const sets = { S: { ...socket, diametersMm } };
    expect(validateCutoutToolSets(sets)).toContain('cutoutToolSets.S.diametersMm');
    expect(expandLinkedSets({ cutoutToolSets: sets }, [linked])).toBeNull();
    const kept = migrateCutoutToolSets(sets, new Set(['S']));
    expect(kept).toStrictEqual({ S: { ...socket, diametersMm: { '13': 20.2 } } });
    expect(validateCutoutToolSets(kept)).toBeNull();
  });
});
