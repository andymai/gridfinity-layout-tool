import type { NewToolSet } from '@/agent/contract';
import { TOOL_FAMILIES } from '@/shared/toolSets/catalog';
import {
  DEFAULT_TOOL_SET_CLEARANCE_MM,
  DEFAULT_TOOL_SET_LABEL_MM,
  type ToolSetSpec,
} from '@/shared/types/toolSet';

/** The recipe of a new tool set, with the defaults of the cutout editor's Add a tool set. */
export function toolSetSpecOf(input: NewToolSet): ToolSetSpec {
  return {
    family: input.family,
    units: input.units,
    sizes: input.sizes,
    style: 'flat',
    clearanceMm: input.clearanceMm ?? DEFAULT_TOOL_SET_CLEARANCE_MM,
    labelSizeMm: input.labelSizeMm ?? DEFAULT_TOOL_SET_LABEL_MM,
    fingerChannel: input.fingerChannel ?? true,
  };
}

/** Why the sizes are not a set the catalog makes, or null when they are. */
export function catalogProblem(spec: ToolSetSpec): string | null {
  const twice = spec.sizes.find((size, i) => spec.sizes.indexOf(size) !== i);
  if (twice !== undefined) return `sizes names ${JSON.stringify(twice)} twice.`;
  const keys = TOOL_FAMILIES[spec.family].table[spec.units].map((entry) => entry.key);
  const unknown = spec.sizes.find((size) => !keys.includes(size));
  if (unknown === undefined) return null;
  return `The ${spec.units} catalog has no size ${JSON.stringify(unknown)}. Its sizes are ${keys.join(', ')}.`;
}
