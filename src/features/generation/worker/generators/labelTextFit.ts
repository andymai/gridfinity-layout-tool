/**
 * Which label captions a design will silently fail to render.
 *
 * Both text hosts drop an overlong run rather than shrinking it: a tab because
 * `resolveUniformTabTextSize` excludes it from the group fit, a plate because
 * one long caption would otherwise shrink the whole set. Either way the part
 * prints blank and the mesh holds no evidence, so the answer has to be reported
 * alongside it.
 *
 * Runs outside the cached feature pipeline (like `generateLabelPlates`), so it
 * cannot change a single triangle of the geometry it reports on.
 */

import type { BinParams } from '@/shared/types/bin';
import { planLowFrontLabel } from '@/shared/utils/lowFrontLabelPlan';
import type { LabelTextOverflow } from '../../bridge/types';
import { planLabelPlateSeats } from './labelTabBuilder';
import { planLabelTabLayout } from '@/shared/utils/labelTabPlan';
import { fitTextSize } from './textBuilder';
import { deeperTabDepth, tooShortForLine } from './labelTabRoom';
import { plateTextFits } from './labelPlateBuilder';
import type { LabelPlateBuildOptions } from './labelPlateBuilder';
import { LABEL_PLATE_V1_CHANNELS, labelPlateTextMode } from '@/shared/constants/labelPlates';
import { deriveDimensions } from './pipeline/context';

export function plateFitOptions(params: BinParams): LabelPlateBuildOptions {
  return {
    textMode: labelPlateTextMode(params.textDefaults.mode),
    textDepthMm: params.textDefaults.depth,
    textDefaults: params.textDefaults,
    v1Channels: LABEL_PLATE_V1_CHANNELS,
  };
}

export function exportLabelTextOverflow(params: BinParams): LabelTextOverflow[] {
  try {
    return planLabelTextOverflow(params);
  } catch {
    // A failed report must not cost the user the export it comes with.
    return [];
  }
}

export function planLabelTextOverflow(params: BinParams): LabelTextOverflow[] {
  return [...tabOverflow(params), ...lowFrontOverflow(params)];
}

function lowFrontOverflow(params: BinParams): LabelTextOverflow[] {
  const opts = plateFitOptions(params);
  return planLowFrontLabel(params).plates.flatMap(({ widthU, text, icon }, index) =>
    plateTextFits({ widthU, text, ...(icon ? { icon } : {}) }, opts)
      ? []
      : [{ scope: 'lowFront' as const, index }]
  );
}

function tabOverflow(params: BinParams): LabelTextOverflow[] {
  if (!params.label.enabled) return [];

  const dim = deriveDimensions(params, false);

  if ((params.label.mode ?? 'text') !== 'socket') {
    return planTabTextOverflow(
      params,
      dim.innerW,
      dim.innerD,
      dim.interiorHeight,
      params.wallThickness
    );
  }

  const opts = plateFitOptions(params);

  // Every planned seat, not just the previewed ones: a caption past the preview
  // ceiling still prints blank on the exported sheet.
  const seats = planLabelPlateSeats(
    params,
    dim.innerW,
    dim.innerD,
    dim.interiorHeight,
    params.wallThickness
  );

  // One entry per CAPTION, not per seat: `edges: 'both'` seats the same
  // compartment's plate at each anchor, and both carry the same text, so the
  // raw seat list would report that caption twice. The tab path dedupes for the
  // same reason — keep the payload canonical rather than leaving it to whatever
  // the consumer happens to do with it.
  const seen = new Set<string>();
  const overflows: LabelTextOverflow[] = [];
  for (const seat of seats) {
    const key = `${seat.scope}:${seat.index}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const spec = {
      widthU: seat.plateWidthU,
      text: seat.text,
      ...(seat.icon ? { icon: seat.icon } : {}),
    };
    if (plateTextFits(spec, opts)) continue;
    overflows.push({ scope: seat.scope, index: seat.index });
  }
  return overflows;
}

/**
 * The tab captions the build drops. It plans with the build's own layout and
 * fit, so its answer is the one the build gives.
 */
function planTabTextOverflow(
  params: BinParams,
  innerW: number,
  innerD: number,
  wallHeight: number,
  wallThickness: number
): LabelTextOverflow[] {
  if (!params.label.enabled) return [];
  if ((params.label.mode ?? 'text') === 'socket') return [];

  const layout = planLabelTabLayout(params, innerW, innerD, wallHeight, wallThickness);
  if (!layout) return [];
  const { plannedRows, spansRows } = layout;

  const scope: LabelTextOverflow['scope'] = spansRows ? 'row' : 'compartment';
  const style = { ...params.textDefaults, ...params.label.textStyle };

  // `edges: 'both'` plans a compartment at two anchors, and a lip or a divider
  // can hide more of one shelf, so each is fitted and the compartment reported once.
  const reported = new Set<number>();
  const overflows: LabelTextOverflow[] = [];
  const short: number[] = [];
  for (const planned of plannedRows) {
    for (const slot of planned.slots) {
      if (!slot.text.trim() || reported.has(slot.cellId)) continue;
      const host = {
        text: slot.text,
        style,
        availW: slot.tabWidth,
        availD: planned.textDepth,
      };
      if (fitTextSize(host) !== null) continue;
      reported.add(slot.cellId);
      if (tooShortForLine(host)) short.push(slot.cellId);
      else overflows.push({ scope, index: slot.cellId });
    }
  }
  if (short.length === 0) return overflows;

  const deeper = deeperTabDepth(
    params,
    { innerW, innerD, wallHeight, wallThickness },
    short,
    (slot, availD) =>
      fitTextSize({ text: slot.text, style, availW: slot.tabWidth, availD }) !== null
  );
  for (const index of short) {
    overflows.push({
      scope,
      index,
      tooShort: true,
      ...(deeper?.cells.has(index) ? { fitsAtDepthMm: deeper.depthMm } : {}),
    });
  }
  overflows.sort((a, b) => a.index - b.index);
  return overflows;
}
