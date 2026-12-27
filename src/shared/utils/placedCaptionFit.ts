/**
 * Whether a placed bin's layout label prints in the blank caption that it fills.
 *
 * The build drops a caption that does not fit at the style's smallest size, and
 * the mesh keeps no record of it. This answers from the same tab plan, plate plan
 * and type plan as the build, without a kernel, so a layout view can ask too.
 *
 * The planners load on demand: the layout editor imports this file on first
 * paint, and few layouts need the answer.
 */

import type { BinParams, TextStyleDefaults } from '@/shared/types/bin';
import { resolveTextStyle } from '@/shared/types/bin';
import {
  LABEL_PLATE_TEXT_BAND_MM,
  LABEL_PLATE_TEXT_MARGIN_MM,
  labelPlateTextMode,
  labelPlateWidthMm,
} from '@/shared/constants/labelPlates';
import { cutoutInterior } from './binDimensions';
import { designLabelPlates } from './labelSocketPlan';
import { blankCaptionSlot } from './placedCaption';
import type { TypeHostBox } from './typePlan';

export type CaptionFit = (caption: string) => boolean;

/** The type style of the one blank caption, and each tab or plate that carries it. */
interface CaptionHosts {
  readonly style: TextStyleDefaults;
  readonly boxes: readonly TypeHostBox[];
}

function plateHosts(params: BinParams, nozzleSizeMm: number): CaptionHosts {
  const mode = labelPlateTextMode(params.textDefaults.mode);
  return {
    style: { ...params.textDefaults, mode: mode === 'deboss' ? 'engrave' : mode, margin: 0 },
    // An icon beside the text takes some of this width, but only the kernel can
    // measure an icon, so a label can count as one that prints when it does not.
    boxes: designLabelPlates(params, nozzleSizeMm)
      .filter((plate) => plate.scope === 'row' || plate.scope === 'compartment')
      .map((plate) => ({
        width: labelPlateWidthMm(plate.widthU) - 2 * LABEL_PLATE_TEXT_MARGIN_MM,
        depth: LABEL_PLATE_TEXT_BAND_MM,
      })),
  };
}

async function tabHosts(params: BinParams): Promise<CaptionHosts> {
  const { labelTabInteriorDims, planLabelTabLayout } = await import('./labelTabPlan');
  const { innerW, innerD } = cutoutInterior(params);
  const height = labelTabInteriorDims(params)?.interiorHeight ?? 0;
  const layout = planLabelTabLayout(params, innerW, innerD, height, params.wallThickness);
  return {
    style: resolveTextStyle(params.textDefaults, params.label.textStyle),
    boxes: (layout?.plannedRows ?? []).flatMap(({ slots, textDepth }) =>
      slots.map((tab) => ({ width: tab.tabWidth, depth: textDepth }))
    ),
  };
}

/**
 * The test of a layout label against the design's one blank caption: true when at
 * least one tab or plate prints it. Null when there is nothing to test against: no
 * such caption, or no tab or plate for it. Rejects when the font did not load, and
 * the next call loads it again.
 */
export async function loadCaptionFit(
  params: BinParams,
  nozzleSizeMm: number
): Promise<CaptionFit | null> {
  if (blankCaptionSlot(params, nozzleSizeMm) === null) return null;
  const isSocket = (params.label.mode ?? 'text') === 'socket';
  const { style, boxes } = isSocket ? plateHosts(params, nozzleSizeMm) : await tabHosts(params);
  if (boxes.length === 0) return null;

  const [{ planTypeBlock, resolveEffectiveFont }, { loadTypeMeasurer }] = await Promise.all([
    import('./typePlan'),
    import('@/shared/fonts/typeFontRegistry'),
  ]);
  const font = resolveEffectiveFont(style.font, style.mode);
  const measurer = await loadTypeMeasurer(font);
  if (measurer === null) throw new Error(`The font ${font} did not load`);
  return (text) => boxes.some((host) => planTypeBlock({ text, style, host }, measurer) !== null);
}
