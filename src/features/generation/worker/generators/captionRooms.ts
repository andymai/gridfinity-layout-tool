/**
 * How much room each plate, floor, lid and pocket caption has, for the ones
 * that print now.
 *
 * These captions take their smallest size from the design's text style, as
 * the wall and tab captions do. The stroke fix raises that size for all of
 * them, so a raise past any one room drops that caption.
 */

import type { BinParams } from '@/shared/types/bin';
import { shouldGenerateLid } from '@/shared/types/bin';
import { resolveLidInputs } from '@/shared/utils/lidInputs';
import {
  labelledCaptions,
  lidElementCaption,
  lidTextElements,
  pocketCaption,
} from './captionHosts';
import { computeFloorTextLayout, floorTextHosts } from './floorTextLayout';
import { plateTextHost } from './labelPlateBuilder';
import { planLabelPlateSeats } from './labelTabBuilder';
import { textRoomMm } from './labelTabRoom';
import { plateFitOptions } from './labelTextFit';
import { lidTextHost } from './lidTextBuilder';
import type { BinDimensions } from './pipeline/types';
import { fitTextSize } from './textBuilder';
import type { TextHostOptions } from './textBuilder';

export function otherCaptionRooms(params: BinParams, dim: BinDimensions): number[] {
  const printed: TextHostOptions[] = [];
  const keep = (host: TextHostOptions | null | undefined): void => {
    if (host && fitTextSize(host) !== null) printed.push(host);
  };

  if (params.label.enabled && params.label.mode === 'socket') {
    const opts = plateFitOptions(params);
    const seats = planLabelPlateSeats(
      params,
      dim.innerW,
      dim.innerD,
      dim.interiorHeight,
      params.wallThickness
    );
    for (const seat of seats) {
      if (seat.text.trim() === '') continue;
      const spec = {
        widthU: seat.plateWidthU,
        text: seat.text,
        ...(seat.icon ? { icon: seat.icon } : {}),
      };
      keep(plateTextHost(spec, opts));
    }
  }

  // Only a solid bin cuts pockets.
  if (dim.solid) {
    const shown = params.cutouts.filter((c) => c.hidden !== true);
    for (const { master, instance, label } of labelledCaptions(shown)) {
      keep(
        pocketCaption(instance, label, params.textDefaults, dim.innerW, dim.innerD, master.array)
          ?.host
      );
    }
  }

  if (shouldGenerateLid(params)) {
    const inputs = resolveLidInputs(params);
    keep(lidTextHost(inputs));
    const { cutouts } = inputs;
    if (cutouts) {
      for (const { instance, label } of lidTextElements(cutouts)) {
        keep(lidElementCaption(instance, label, cutouts)?.host);
      }
    }
  }

  const rooms = printed.map(textRoomMm);
  // The floor caption takes whichever clear stretch holds it largest.
  if (computeFloorTextLayout(params, dim) !== null) {
    rooms.push(Math.max(0, ...floorTextHosts(params, dim).map(textRoomMm)));
  }
  return rooms;
}
