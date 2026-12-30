import { paramsFingerprint } from '@/shared/generation/paramsFingerprint';
import { DEFAULT_BIN_PARAMS } from '../constants/defaults';
import type { BinParams } from '../types';
import { hasMountingMagnets } from '../types/base';

/**
 * Fields written into a design that nobody edited, so they say nothing about
 * work: settings write the nozzle, the owning layout syncs its units, magnet
 * anchor and low-profile feet (`useSyncPhysicalUnits`), and migration fills
 * `textDefaults`, which only shapes text that the text fields already count.
 * Every other field is an edit, including fields added after this list.
 */
const WRITTEN_FOR_THE_USER: ReadonlySet<string> = new Set<keyof BinParams>([
  'nozzleSizeMm',
  'magnetAnchor',
  'gridUnitMm',
  'gridUnitMmY',
  'heightUnitMm',
  'textDefaults',
]);

function partOf(params: BinParams): Record<string, unknown> {
  return {
    ...Object.fromEntries(
      Object.entries(params).filter(([field]) => !WRITTEN_FOR_THE_USER.has(field))
    ),
    base: {
      ...params.base,
      lowProfile: undefined,
      // The remembered clearance sizes the holes of a new bin that has none yet.
      ...(hasMountingMagnets(params.base)
        ? {}
        : { magnetDiameter: undefined, magnetClearance: undefined }),
    },
    // The unit sync resizes a lid even while it is off.
    lid: params.lid.enabled ? params.lid : { enabled: false },
  };
}

/**
 * True while a bin has only the settings it got at the start, which were `start`. A text
 * preset counts here: a difference is a person's pick, or an older design, which is not new.
 */
export function isUntouchedSince(start: BinParams, params: BinParams): boolean {
  const settings = (bin: BinParams): string => paramsFingerprint([partOf(bin), bin.textDefaults]);
  return settings(params) === settings(start);
}

let defaultPart: string | null = null;

/** True for the "Untitled Bin" a first designer visit saves, until someone edits it. */
export function isUntouchedDefault(params: BinParams): boolean {
  defaultPart ??= paramsFingerprint(partOf(DEFAULT_BIN_PARAMS));
  return paramsFingerprint(partOf(params)) === defaultPart;
}
