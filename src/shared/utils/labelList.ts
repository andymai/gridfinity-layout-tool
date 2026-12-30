import type { BinParams } from '@/shared/types/bin';
import { TEXT_MAX_LENGTH, spanningTabEligible } from '@/shared/types/bin';
import { DESIGNER_CONSTRAINTS } from '@/shared/constants/bin';
import { effectiveLabelSocketClearance } from '@/shared/constants/labelPlates';
import { cutoutInterior } from '@/shared/utils/binDimensions';
import { getCompartmentReadingOrder } from '@/shared/utils/compartmentGrid';
import { labelTabsSpanRows } from '@/shared/utils/labelSocketPlan';
import { lowFrontTabRoom } from '@/shared/utils/lowFrontPlan';

export const LABEL_LIST_MAX_LINES = 100;

export const LABEL_LIST_MAX_TEXTS = DESIGNER_CONSTRAINTS.MAX_COMPARTMENT_GRID ** 2;

export const LABEL_LIST_MAX_BYTES = 32_000;

export interface LabelListSlots {
  readonly scope: 'compartment' | 'row';
  readonly indices: readonly number[];
}

export function captionRows(params: BinParams): number[] {
  const { label, compartments } = params;
  const edges = label.edges ?? 'back';
  const fit = {
    tabDepth: label.depth,
    inset: label.inset ?? 0,
    cellD: cutoutInterior(params).innerD / compartments.rows,
    bothEdges: edges === 'both',
    tabRoom: lowFrontTabRoom(params) ?? undefined,
  };
  const rows: number[] = [];
  for (let row = 0; row < compartments.rows; row++) {
    const hosts =
      ((edges === 'back' || edges === 'both') &&
        spanningTabEligible(compartments, row, 'back', fit)) ||
      ((edges === 'front' || edges === 'both') &&
        spanningTabEligible(compartments, row, 'front', fit));
    if (hosts) rows.push(row);
  }
  return rows;
}

export function labelListSlots(
  params: BinParams,
  nozzleSizeMm: number | undefined = params.nozzleSizeMm
): LabelListSlots {
  const clearanceMm = effectiveLabelSocketClearance(nozzleSizeMm, params.label.plateFitOffset);
  if (labelTabsSpanRows(params, clearanceMm)) {
    return { scope: 'row', indices: captionRows(params) };
  }
  return { scope: 'compartment', indices: getCompartmentReadingOrder(params.compartments) };
}

function placeTexts(
  texts: readonly string[] | undefined,
  indices: readonly number[],
  line: readonly string[]
): string[] | undefined {
  const next = texts?.slice() ?? [];
  indices.forEach((index, k) => {
    while (next.length <= index) next.push('');
    next[index] = line[k] ?? '';
  });
  while (next.length > 0 && next[next.length - 1] === '') next.pop();
  return next.length > 0 ? next : undefined;
}

export function withLabelListLine(
  params: BinParams,
  lineIndex: number,
  nozzleSizeMm?: number
): BinParams {
  const { labelList, ...design } = params;
  const line = labelList?.[lineIndex] ?? [];
  const slots = labelListSlots(params, nozzleSizeMm);
  if (slots.scope === 'row') {
    return {
      ...design,
      label: { ...design.label, rowTexts: placeTexts(design.label.rowTexts, slots.indices, line) },
    };
  }
  return {
    ...design,
    compartments: {
      ...design.compartments,
      compartmentTexts: placeTexts(design.compartments.compartmentTexts, slots.indices, line),
    },
  };
}

function normalizeLine(value: unknown): string[] | null {
  if (!Array.isArray(value)) return null;
  const line = value
    .slice(0, LABEL_LIST_MAX_TEXTS)
    .map((text: unknown) => (typeof text === 'string' ? text.slice(0, TEXT_MAX_LENGTH) : ''));
  while (line.length > 0 && line[line.length - 1] === '') line.pop();
  return line.some((text) => text.trim() !== '') ? line : null;
}

export function normalizeLabelList(value: unknown): string[][] | undefined {
  if (!Array.isArray(value)) return undefined;
  const encoder = new TextEncoder();
  const lines: string[][] = [];
  let bytes = 2;
  for (const entry of value as unknown[]) {
    if (lines.length >= LABEL_LIST_MAX_LINES) break;
    const line = normalizeLine(entry);
    if (line === null) continue;
    const lineBytes = encoder.encode(JSON.stringify(line)).length + (lines.length > 0 ? 1 : 0);
    if (bytes + lineBytes > LABEL_LIST_MAX_BYTES) break;
    bytes += lineBytes;
    lines.push(line);
  }
  return lines.length > 0 ? lines : undefined;
}
