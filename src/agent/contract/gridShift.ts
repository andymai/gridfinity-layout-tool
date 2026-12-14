import { z } from 'zod';

const signedMm = z.number().min(-100_000).max(100_000);
const limitMm = z.number().min(0).max(100_000);

/**
 * The manual grid shift of a shaped drawer, named as the drawer stores it.
 * Present only when the shift has an effect: a shaped drawer whose plate
 * syncs with the layout.
 */
export const gridShiftData = z
  .object({
    gridShiftX: signedMm,
    gridShiftY: signedMm,
    limitMm: z.object({ x: limitMm, y: limitMm }).strict(),
    // Optional: a tab that loaded before these fields sends the read without them.
    marginsMm: z
      .object({ left: signedMm, right: signedMm, front: signedMm, back: signedMm })
      .strict()
      .optional(),
    centeredMm: z.object({ x: signedMm, y: signedMm }).strict().optional(),
  })
  .strict();
export type GridShiftData = z.infer<typeof gridShiftData>;

const signed = (v: number): string => (v > 0 ? `+${v}` : `${v}`);

export function formatGridShift(shift: GridShiftData): string {
  const lines = [
    `Grid shift in the drawer shape: gridShiftX ${signed(shift.gridShiftX)} mm, gridShiftY ${signed(shift.gridShiftY)} mm from where the grid aligns by itself. gridShiftX can go from -${shift.limitMm.x} to ${shift.limitMm.x} mm and gridShiftY from -${shift.limitMm.y} to ${shift.limitMm.y} mm. A positive gridShiftX moves the grid to the right, and a positive gridShiftY moves it to the back.`,
  ];
  const m = shift.marginsMm;
  if (m) {
    lines.push(
      `Room between the grid and the outer edges of the drawer shape: left ${m.left} mm, right ${m.right} mm, front ${m.front} mm and back ${m.back} mm. A negative value is where the grid reaches past the shape.`
    );
  }
  const c = shift.centeredMm;
  if (c) {
    lines.push(
      `gridShiftX ${c.x} and gridShiftY ${c.y} center the grid in the shape, as far as the range allows.`
    );
  }
  return lines.join('\n');
}
