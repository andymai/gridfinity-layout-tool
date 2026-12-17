import { z } from 'zod';

const mm = z.number().min(0).max(100_000);

/** Sizes in mm from the numbers that the build uses; `designSizes` in `src/shared/utils` makes them. */
export const measuredSizes = z
  .object({
    outer: z.object({ width: mm, depth: mm, cornerRadius: mm.nullable() }).strict(),
    cavity: z.object({ width: mm, depth: mm, height: mm, cornerRadius: mm }).strict().nullable(),
    /** Heights above the underside of the printed body. */
    tops: z
      .object({
        floor: mm.nullable(),
        dividers: mm.nullable(),
        tabs: mm.nullable(),
        wall: mm,
        lip: mm.nullable(),
      })
      .strict(),
    lid: z
      .object({ width: mm, depth: mm, cornerRadius: mm, plateThickness: mm, aboveLip: mm })
      .strict()
      .nullable(),
  })
  .strict();
export type MeasuredSizes = z.infer<typeof measuredSizes>;

const n = (value: number): string => String(Math.round(value * 100) / 100);

function formatTops(tops: MeasuredSizes['tops']): string {
  const parts = [
    tops.floor === null ? null : `floor ${n(tops.floor)}`,
    tops.dividers === null ? null : `dividers ${n(tops.dividers)}`,
    tops.tabs === null ? null : `label tabs ${n(tops.tabs)}`,
    `walls ${n(tops.wall)}`,
    tops.lip === null ? null : `stacking lip ${n(tops.lip)}`,
  ].filter((part) => part !== null);
  return `- Tops, in mm above the underside of the printed body: ${parts.join(', ')}. Compare two of them to say which part stands higher.`;
}

export function formatMeasuredSizes(sizes: MeasuredSizes): string[] {
  const { outer, cavity, lid } = sizes;
  const corner =
    outer.cornerRadius === null
      ? 'a shaped footprint, so its corners differ'
      : `upright corner radius ${n(outer.cornerRadius)}`;
  const lines = [
    'Measured sizes, in mm, from the numbers that the build uses. Give these and do not estimate:',
    `- Outside of the body: ${n(outer.width)} x ${n(outer.depth)}, ${corner}.`,
    cavity === null
      ? '- Inside: no single cavity to measure (a solid or base-only bin, an open floor, or a shaped footprint).'
      : `- Inside, as the Dimensions readout shows it: ${n(cavity.width)} x ${n(cavity.depth)}, ${n(cavity.height)} from the floor top to the wall top, upright corner radius ${n(cavity.cornerRadius)}. Width and depth are the narrowest the cavity gets.`,
    formatTops(sizes.tops),
  ];
  if (lid !== null) {
    lines.push(
      `- Lid: ${n(lid.width)} x ${n(lid.depth)} outside, upright corner radius ${n(lid.cornerRadius)}, a top plate ${n(lid.plateThickness)} thick. Its highest face stands ${n(lid.aboveLip)} above the top of the stacking lip.`
    );
  }
  return lines;
}
