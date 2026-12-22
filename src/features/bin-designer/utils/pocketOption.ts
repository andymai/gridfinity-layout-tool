import { CUTOUT_CHANGE_LIMITS } from '@/agent/contract';
import type { PocketOption } from '@/agent/contract';
import { err, ok } from '@/core/result';
import type { Result } from '@/core/result';
import { trapezoidMaxCornerRadius } from '@/shared/utils/cutoutTrapezoid';
import {
  cutoutDepthFrame,
  cutoutDepthMode,
  cutoutFloorRange,
  floorUnderCutout,
  hasDepthModes,
  throughBlockedReason,
} from '@/shared/utils/cutoutDepth';
import { arrayInstanceCount } from '@/shared/utils/cutoutArray';
import { FINGER_SHAPES } from '@/shared/utils/fingerAccess';
import type { CutoutThroughBlock } from '@/shared/utils/cutoutDepth';
import { CHAMFER_SHAPES, CLEARANCE_SHAPES, LEAN_SHAPES, isCradle, maxEntryChamfer } from '../types';
import type { BinParams, Cutout } from '../types';
import { binBoard } from '../components/panel/CutoutsSection/packIntoBin';
import { openSidesPatch } from './pocketOpenSides';
import { repeatPatch } from './pocketRepeat';
import { scoopPatch } from './pocketScoop';
import { splitPatch } from './pocketSplit';

const CRADLE_INERT: ReadonlySet<PocketOption> = new Set([
  'cornerRadius',
  'chamferWidth',
  'entryProfile',
  'leanDeg',
  'scoop',
]);

const round = (value: number): number => Math.round(value * 100) / 100;

const isLength = (value: unknown): value is number =>
  typeof value === 'number' && Number.isFinite(value) && value >= 0;

const THROUGH_BLOCKS: Readonly<Record<CutoutThroughBlock, string>> = {
  group: 'A pocket in a group does not cut through.',
  tilt: 'A leaning pocket does not cut through. Set leanDeg to 0 first.',
  cradle: 'A cradle does not cut through.',
  taper: 'No pocket cuts through beside a tapered wall.',
  feet: 'No pocket cuts through a bin with detachable feet.',
  nesting: 'No pocket cuts through a Nesting body.',
};

function depthPatch(
  pocket: Cutout,
  field: 'depthMode' | 'floorMm',
  value: unknown,
  design: BinParams
): Result<Partial<Cutout>, string> {
  if (!hasDepthModes(pocket)) return err(`A ${pocket.shape} pocket has a fixed depth only.`);
  const frame = cutoutDepthFrame(design);
  const range = cutoutFloorRange(frame);
  if (field === 'floorMm') {
    if (cutoutDepthMode(pocket) !== 'floor') {
      return err('floorMm goes with depthMode floor. Set depthMode to floor first.');
    }
    return isLength(value) && value >= range.min && value <= range.max
      ? ok({ floorMm: value })
      : err(`floorMm is in mm, from ${range.min} to ${range.max} in this bin.`);
  }
  if (value === 'fixed') return ok({ depthMode: undefined });
  if (value === 'floor') {
    // As the control: from the floor that the pocket has, so the mode alone does not move it.
    const floor = pocket.floorMm ?? floorUnderCutout(pocket, frame);
    return ok({ depthMode: 'floor', floorMm: Math.min(range.max, Math.max(range.min, floor)) });
  }
  if (value !== 'through') return err('depthMode is fixed, floor or through.');
  const blocked = throughBlockedReason(pocket, design);
  return blocked === null ? ok({ depthMode: 'through' }) : err(THROUGH_BLOCKS[blocked]);
}

export function pocketOptionPatch(
  pocket: Cutout,
  field: PocketOption,
  value: unknown,
  design: BinParams
): Result<Partial<Cutout>, string> {
  // A cradle keeps these fields stored and inert, and the editor hides their controls.
  if (isCradle(pocket) && CRADLE_INERT.has(field)) {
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
    case 'scoop':
      return scoopPatch(pocket, value, design);
    case 'openSides':
      return openSidesPatch(pocket, value, design);
    case 'split':
      return splitPatch(pocket, value, design);
    case 'cradle': {
      if (pocket.shape !== 'rectangle') return err('Only a rectangle is a cradle.');
      if (typeof value !== 'boolean') return err('cradle is true or false.');
      return ok({ cradle: value ? true : undefined });
    }
    case 'finger': {
      if (!FINGER_SHAPES.includes(pocket.shape)) {
        return err(
          `Only a slot or a circle is a finger cut. For a finger cut beside this ${pocket.shape} pocket, use fingerAccess.<n> with its id.`
        );
      }
      if (value !== null && value !== 'curved' && value !== 'flat') {
        return err('finger is curved, flat or null.');
      }
      return ok({ finger: value === null ? undefined : { bottom: value } });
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
    case 'depthMode':
    case 'floorMm':
      return depthPatch(pocket, field, value, design);
    case 'repeat':
      return repeatPatch(
        pocket,
        value,
        binBoard(design),
        // A hidden pocket cuts nothing, and the checks place none of its copies.
        design.cutouts.reduce((sum, c) => {
          if (c.id === pocket.id || c.hidden === true) return sum;
          return sum + (c.array ? arrayInstanceCount(c.array) : 1);
        }, 0)
      );
    case 'labelMode': {
      if (pocket.shape === 'text')
        return err('A text pocket is its own caption, with no label plate.');
      if (value === 'socket') return ok({ labelMode: 'socket', engraveLabel: true });
      return value === 'engrave'
        ? ok({ labelMode: 'engrave' })
        : err('labelMode is engrave or socket.');
    }
    case 'leanDeg': {
      if (!LEAN_SHAPES.includes(pocket.shape))
        return err(`A ${pocket.shape} pocket does not lean.`);
      const max = CUTOUT_CHANGE_LIMITS.LEAN_DEG;
      if (typeof value !== 'number' || !Number.isInteger(value) || Math.abs(value) > max) {
        return err(`leanDeg is in whole degrees, from ${-max} to ${max}.`);
      }
      // The builder leaves a bottom under a leaning pocket, so its through mode would be inert.
      if (value !== 0 && cutoutDepthMode(pocket) === 'through') {
        return err(
          'A pocket that cuts through does not lean. Set depthMode to fixed or floor first.'
        );
      }
      return ok({ leanDeg: value === 0 ? undefined : value });
    }
  }
}
