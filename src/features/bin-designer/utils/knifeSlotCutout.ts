/**
 * Build a `knifeSlot` cutout from a knife preset, without the editor. The
 * cutout editor and Ask AI share this, so a slot placed either way is the same.
 */

import type { Cutout, KnifeSlotOpenEnd, KnifeSpec } from '@/features/bin-designer/types';
import { KNIFE_SLOT_DEFAULT_CHAMFER, knifeSlotDimensions } from '@/features/bin-designer/types';
import { knifeSlotPresetById } from '@/features/bin-designer/components/panel/CutoutsSection/knifeSlotPresets';

/** Which end the handle leaves through, or `enclosed` for neither. */
export type KnifeSlotHandleSide = KnifeSlotOpenEnd | 'enclosed';

export const KNIFE_SLOT_HANDLE_SIDES: readonly KnifeSlotHandleSide[] = ['start', 'end', 'enclosed'];

/** The cut a knife needs: slot length, thickness and depth (mm). */
export interface KnifeSlotSize {
  readonly width: number;
  readonly depth: number;
  readonly cutDepth: number;
}

export function knifeSlotSize(knife: KnifeSpec): KnifeSlotSize {
  const dims = knifeSlotDimensions(knife);
  return { width: dims.widthMm, depth: dims.depthMm, cutDepth: dims.cutDepthMm };
}

/** A knife spec with the handle side replaced; `enclosed` drops `openEnd`. */
export function withKnifeHandleSide(knife: KnifeSpec, handleSide: KnifeSlotHandleSide): KnifeSpec {
  const { openEnd: _current, ...rest } = knife;
  return handleSide === 'enclosed' ? rest : { ...rest, openEnd: handleSide };
}

export interface KnifeSlotCutoutInput {
  readonly id: string;
  /** An id from `KNIFE_SLOT_PRESETS`. */
  readonly presetId: string;
  readonly handleSide: KnifeSlotHandleSide;
  /** Bottom-left corner of the unrotated slot box (mm). */
  readonly x: number;
  readonly y: number;
  /** Quarter turns; the slot snaps to a wall-aligned angle in [0, 360). */
  readonly quarterTurns: number;
}

/** `undefined` when `presetId` names no preset. */
export function knifeSlotCutout(input: KnifeSlotCutoutInput): Cutout | undefined {
  const preset = knifeSlotPresetById(input.presetId);
  if (!preset) return undefined;
  const knife = withKnifeHandleSide(preset.knife, input.handleSide);
  const size = knifeSlotSize(knife);
  const steps = ((Math.round(input.quarterTurns) % 4) + 4) % 4;
  return {
    id: input.id,
    shape: 'knifeSlot',
    x: input.x,
    y: input.y,
    width: size.width,
    depth: size.depth,
    cutDepth: size.cutDepth,
    rotation: steps * 90,
    cornerRadius: 0,
    label: '',
    groupId: null,
    knife,
    chamferWidth: KNIFE_SLOT_DEFAULT_CHAMFER,
  };
}
