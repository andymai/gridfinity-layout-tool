import { CUTOUT_CHANGE_LIMITS } from '@/agent/contract';
import type { PocketOption } from '@/agent/contract';
import { err, ok } from '@/core/result';
import type { Result } from '@/core/result';
import { trapezoidMaxCornerRadius } from '@/shared/utils/cutoutTrapezoid';
import { CHAMFER_SHAPES, CLEARANCE_SHAPES, isCradle, maxEntryChamfer } from '../types';
import type { Cutout } from '../types';

const round = (value: number): number => Math.round(value * 100) / 100;

const isLength = (value: unknown): value is number =>
  typeof value === 'number' && Number.isFinite(value) && value >= 0;

export function pocketOptionPatch(
  pocket: Cutout,
  field: PocketOption,
  value: unknown
): Result<Partial<Cutout>, string> {
  // A cradle keeps these fields stored and inert, and the editor hides their controls.
  if (isCradle(pocket) && field !== 'clearance' && field !== 'keepApart') {
    return err(`A cradle takes no ${field}: its floor is an arc, with plain edges.`);
  }
  switch (field) {
    case 'clearance': {
      if (!CLEARANCE_SHAPES.includes(pocket.shape)) {
        return err(`A ${pocket.shape} pocket takes no clearance. Set its width and depth.`);
      }
      return isLength(value) && value <= CUTOUT_CHANGE_LIMITS.CLEARANCE_MM
        ? ok({ clearance: value })
        : err(`clearance is in mm, from 0 to ${CUTOUT_CHANGE_LIMITS.CLEARANCE_MM}.`);
    }
    case 'chamferWidth': {
      const max = CHAMFER_SHAPES.includes(pocket.shape) ? maxEntryChamfer(pocket.cutDepth) : 0;
      if (max <= 0) return err(`A ${pocket.shape} pocket of this depth takes no entry chamfer.`);
      return isLength(value) && value <= max
        ? ok({ chamferWidth: value })
        : err(`chamferWidth is in mm, from 0 to ${round(max)} at this cut depth.`);
    }
    case 'entryProfile': {
      if (!CHAMFER_SHAPES.includes(pocket.shape)) {
        return err(`A ${pocket.shape} pocket takes no entry profile.`);
      }
      if (value !== 'chamfer' && value !== 'round') {
        return err('entryProfile is chamfer or round.');
      }
      // The editor stores no profile for a chamfer, which is the default.
      return ok({ entryProfile: value === 'chamfer' ? undefined : value });
    }
    case 'cornerRadius': {
      const max =
        pocket.shape === 'rectangle'
          ? Math.min(pocket.width, pocket.depth) / 2
          : pocket.shape === 'trapezoid'
            ? trapezoidMaxCornerRadius(pocket)
            : null;
      if (max === null) return err('Only a rectangle or a trapezoid takes a corner radius.');
      return isLength(value) && value <= max + 1e-9
        ? ok({ cornerRadius: value })
        : err(`cornerRadius is in mm, from 0 to ${round(max)} for this pocket.`);
    }
    case 'keepApart': {
      if (pocket.shape === 'text')
        return err('A text caption cuts no pocket, so it has no spacing.');
      if (value !== null && typeof value !== 'boolean') {
        return err('keepApart is true, false, or null for the spacing of the bin.');
      }
      return ok({ keepApart: value ?? undefined });
    }
  }
}
