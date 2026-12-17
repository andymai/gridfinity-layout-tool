import { z } from 'zod';

const mm = z.number().min(0).max(100_000);

/** Sizes in mm from the numbers that the build uses; `designSizes` in `src/shared/utils` makes them. */
export const measuredSizes = z
  .object({
    outer: z
      .object({ width: mm, depth: mm, cornerRadius: mm.nullable(), lean: mm.nullable() })
      .strict(),
    cavity: z
      .object({ width: mm, depth: mm, height: mm, cornerRadius: mm.nullable() })
      .strict()
      .nullable(),
    /** Heights above the underside of the printed body. */
    tops: z
      .object({
        floor: mm.nullable(),
        raisedFloors: z.object({ lowest: mm, highest: mm }).strict().nullable(),
        dividers: mm.nullable(),
        tabs: mm.nullable(),
        tabRims: mm.nullable(),
        wall: mm,
        lip: mm.nullable(),
      })
      .strict(),
    lid: z
      .object({
        width: mm,
        depth: mm,
        cornerRadius: mm.nullable(),
        plateThickness: mm,
        aboveLip: mm,
      })
      .strict()
      .nullable(),
  })
  .strict();
export type MeasuredSizes = z.infer<typeof measuredSizes>;

const n = (value: number): string => String(Math.round(value * 100) / 100);

function formatTops(tops: MeasuredSizes['tops']): string {
  const raised = tops.raisedFloors;
  const parts = [
    tops.floor === null ? null : `base floor ${n(tops.floor)}`,
    raised === null
      ? null
      : raised.lowest === raised.highest
        ? `raised compartment floors ${n(raised.highest)}`
        : `raised compartment floors ${n(raised.lowest)} to ${n(raised.highest)}`,
    tops.dividers === null ? null : `dividers ${n(tops.dividers)}`,
    tops.tabs === null ? null : `label tab shelves ${n(tops.tabs)}`,
    tops.tabRims === null ? null : `the retaining rims on the tabs ${n(tops.tabRims)}`,
    `walls ${n(tops.wall)}`,
    tops.lip === null ? null : `stacking lip ${n(tops.lip)}`,
  ].filter((part) => part !== null);
  return `- Tops, in mm above the underside of the printed body: ${parts.join(', ')}. Compare two of them to say which part stands higher.`;
}

function formatCavity(cavity: MeasuredSizes['cavity']): string {
  if (cavity === null) {
    return '- Inside: no single cavity to measure (a solid or base-only bin, an open floor, or a shaped footprint).';
  }
  const corner =
    cavity.cornerRadius === null
      ? 'the interior fillet rounds the upright corners, to a radius that the build fits to each compartment'
      : `upright corner radius ${n(cavity.cornerRadius)}`;
  return `- Inside, as the Dimensions readout shows it: ${n(cavity.width)} x ${n(cavity.depth)}, ${n(cavity.height)} from the floor top to the wall top, ${corner}. This is the whole cavity before dividers split it, so each compartment is smaller. An overhang counts in the width and depth, and a tapered wall counts where it meets the floor. When every compartment is raised, the height starts at the lowest raised floor.`;
}

export function formatMeasuredSizes(sizes: MeasuredSizes): string[] {
  const { outer, lid } = sizes;
  const corner =
    outer.cornerRadius === null
      ? 'a shaped footprint, so its corners differ, and the size is the box around its cells'
      : `upright corner radius ${n(outer.cornerRadius)}`;
  const lean =
    outer.lean === null
      ? ''
      : ` The bin leans: its top stands ${n(outer.lean)} past its footprint, and the size counts that.`;
  const lines = [
    'Measured sizes, in mm, from the numbers that the build uses. Give these and do not estimate:',
    `- Outside of the body: ${n(outer.width)} x ${n(outer.depth)}, ${corner}.${lean}`,
    formatCavity(sizes.cavity),
    formatTops(sizes.tops),
  ];
  if (lid !== null) {
    const lidCorner =
      lid.cornerRadius === null
        ? 'a shaped outline, so its corners differ'
        : `upright corner radius ${n(lid.cornerRadius)}`;
    lines.push(
      `- Lid: ${n(lid.width)} x ${n(lid.depth)} outside, ${lidCorner}, a top plate ${n(lid.plateThickness)} thick. Its highest face stands ${n(lid.aboveLip)} above the top of the stacking lip.`
    );
  }
  return lines;
}
