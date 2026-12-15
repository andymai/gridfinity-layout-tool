/**
 * Which designs will print type too fine to resolve.
 *
 * A glyph's narrowest stem shrinks with the rendered size, and below roughly
 * two extrusion widths the slicer stops putting a wall between two edges: the
 * letterforms print as a blob. Nothing about that is visible in the mesh, which
 * is watertight and correctly shaped, so the answer has to be reported
 * alongside it the way {@link planLabelTextOverflow} reports blank captions.
 *
 * The narrowest stem is monotonic in size for a given face, so the binding case
 * is always the SMALLEST size the design renders. Walls and label tabs are
 * where that happens in practice: a wall caption shrinks to clear a handle, and
 * a tab is small to begin with. No stem is read on the lid, because its
 * host face is the largest in the design and its size can only be the binding
 * one if a wall or tab already tripped the warning.
 *
 * Runs outside the cached feature pipeline, so it cannot change a triangle of
 * the geometry it reports on.
 */

import type { BinParams } from '@/shared/types/bin';
import { resolveTextStyle } from '@/shared/types/bin';
import { STEM_FIX_GROWTH, planMinStemMm, sizeLimitFor } from '@/shared/utils/typePlan';
import type { TypeBlockPlan } from '@/shared/utils/typePlan';
import type { TypeStem } from '../../bridge/types';
import { computeWallTextLayouts } from './wallTextLayout';
import { resolveUniformTabTextSize } from './labelTabBuilder';
import { planLabelTabLayout } from '@/shared/utils/labelTabPlan';
import { getTypeMeasurer, planTextForHost } from './textBuilder';
import type { TextHostOptions } from './textBuilder';
import { deeperTabDepth, textRoomMm } from './labelTabRoom';
import { deriveDimensions } from './pipeline/context';
import { otherCaptionRooms } from './captionRooms';

/** A size within this of its room has none left to grow into. */
const AT_ROOM_EPSILON_MM = 0.05;

interface Caption {
  readonly plan: TypeBlockPlan;
  readonly host: TextHostOptions;
  /** The compartment (or row) of a tab caption; absent on a wall. */
  readonly tabCell?: number;
}

export function planTypeStem(params: BinParams): TypeStem | undefined {
  const dim = deriveDimensions(params, false);
  const captions: Caption[] = [];

  for (const layout of computeWallTextLayouts(params, dim)) {
    captions.push({
      plan: layout.plan,
      host: {
        text: layout.text,
        style: layout.style,
        availW: layout.availW,
        availD: layout.availD,
      },
    });
  }

  const tabDims = {
    innerW: dim.innerW,
    innerD: dim.innerD,
    wallHeight: dim.interiorHeight,
    wallThickness: params.wallThickness,
  };
  const labelStyle = resolveTextStyle(params.textDefaults, params.label.textStyle);
  if (params.label.enabled && (params.label.mode ?? 'text') !== 'socket') {
    const layout = planLabelTabLayout(
      params,
      tabDims.innerW,
      tabDims.innerD,
      tabDims.wallHeight,
      tabDims.wallThickness
    );
    for (const row of layout?.plannedRows ?? []) {
      const depth = row.dims.tabDepth - row.textInset;
      const shared = resolveUniformTabTextSize(params, row.slots, depth);
      for (const slot of row.slots) {
        if (!slot.text.trim()) continue;
        const host: TextHostOptions = {
          text: slot.text,
          style: labelStyle,
          availW: slot.tabWidth,
          availD: depth,
          hostKind: 'plaque',
          ...(shared !== undefined ? { sharedSizeMm: shared } : {}),
        };
        const plan = planTextForHost(host);
        if (plan) captions.push({ plan, host, tabCell: slot.cellId });
      }
    }
  }

  const measurer = getTypeMeasurer();
  let worst: { stem: number; caption: Caption } | null = null;
  for (const caption of captions) {
    const stem = planMinStemMm(caption.plan, measurer);
    if (stem === null) continue;
    if (!worst || stem < worst.stem) worst = { stem, caption };
  }
  if (!worst) return undefined;

  const { plan, host, tabCell } = worst.caption;
  const roomMm = textRoomMm(host);
  const minRoomMm = Math.min(
    ...captions.map((c) => (c === worst.caption ? roomMm : textRoomMm(c.host))),
    ...otherCaptionRooms(params, dim)
  );
  const stem: TypeStem = { minStemMm: worst.stem, fontSizeMm: plan.fontSize, roomMm, minRoomMm };
  if (plan.fontSize < roomMm - AT_ROOM_EPSILON_MM) return stem;

  // The host, not the style, holds this caption back. Only a tab can grow, and
  // the fix raises the style's size limit with it, so the depth offered is the
  // first at which the build sizes the caption, row and limit included, grown.
  const target = STEM_FIX_GROWTH * plan.fontSize;
  const limit = sizeLimitFor(params.textDefaults, params.label.textStyle, target);
  const grown: BinParams = {
    ...params,
    textDefaults: { ...params.textDefaults, ...limit.textDefaults },
    label: { ...params.label, textStyle: { ...params.label.textStyle, ...limit.label } },
  };
  const grownStyle = resolveTextStyle(grown.textDefaults, grown.label.textStyle);
  const deeperTabMm =
    tabCell === undefined
      ? undefined
      : deeperTabDepth(params, tabDims, [tabCell], (slot, availD, row) => {
          const shared = resolveUniformTabTextSize(grown, row.slots, availD);
          const next = planTextForHost({
            text: slot.text,
            style: grownStyle,
            availW: slot.tabWidth,
            availD,
            hostKind: 'plaque',
            ...(shared !== undefined ? { sharedSizeMm: shared } : {}),
          });
          return next !== null && next.fontSize >= target - AT_ROOM_EPSILON_MM;
        })?.depthMm;
  return { ...stem, atRoom: true, ...(deeperTabMm === undefined ? {} : { deeperTabMm }) };
}
