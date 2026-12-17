import { measuredSizes } from '@/agent/contract/measuredSizes';
import type { MeasuredSizes } from '@/agent/contract/measuredSizes';
import type { BinParams } from '@/shared/types/bin';
import { designSizes } from '@/shared/utils/designSizes';
import type { DesignSizes } from '@/shared/utils/designSizes';

const mm = (value: number): number => Math.round(value * 100) / 100;
const mmOrNull = (value: number | null): number | null => (value === null ? null : mm(value));

function rounded(sizes: DesignSizes): MeasuredSizes {
  const { outer, cavity, tops, lid } = sizes;
  return {
    outer: {
      width: mm(outer.width),
      depth: mm(outer.depth),
      cornerRadius: mmOrNull(outer.cornerRadius),
      lean: mmOrNull(outer.lean),
    },
    cavity:
      cavity === null
        ? null
        : {
            width: mm(cavity.width),
            depth: mm(cavity.depth),
            height: mm(cavity.height),
            cornerRadius: mmOrNull(cavity.cornerRadius),
          },
    tops: {
      floor: mmOrNull(tops.floor),
      raisedFloors:
        tops.raisedFloors === null
          ? null
          : { lowest: mm(tops.raisedFloors.lowest), highest: mm(tops.raisedFloors.highest) },
      dividers: mmOrNull(tops.dividers),
      tabs: mmOrNull(tops.tabs),
      tabRims: mmOrNull(tops.tabRims),
      wall: mm(tops.wall),
      lip: mmOrNull(tops.lip),
    },
    lid:
      lid === null
        ? null
        : {
            width: mm(lid.width),
            depth: mm(lid.depth),
            cornerRadius: mmOrNull(lid.cornerRadius),
            plateThickness: mm(lid.plateThickness),
            aboveLip: mm(lid.aboveLip),
          },
  };
}

/** The measured sizes of a design's settings after migration, or undefined where they give no bin to measure. */
export function measuredSizesOf(params: unknown): MeasuredSizes | undefined {
  if (params === null || typeof params !== 'object') return undefined;
  try {
    const parsed = measuredSizes.safeParse(rounded(designSizes(params as BinParams)));
    return parsed.success ? parsed.data : undefined;
  } catch {
    return undefined;
  }
}
