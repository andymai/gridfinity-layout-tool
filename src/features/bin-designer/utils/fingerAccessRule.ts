import { err, ok } from '@/core/result';
import type { Result } from '@/core/result';
import {
  fingerAccessBlockedReason,
  planFingerAccess,
} from '../components/panel/CutoutsSection/fingerAccessPlan';
import { isCutoutOffBoard } from '../components/panel/CutoutsSection/offBoardCutouts';
import { binBoard } from '../components/panel/CutoutsSection/packIntoBin';
import { nextTopZIndexIn } from '../store/slices/cutoutSliceHelpers';
import type { BinParams, Cutout } from '../types';
import { binDimensions } from '@/shared/utils/binDimensions';
import { solidFillOffsetMm } from '@/shared/utils/cutoutFill';
import { withFingerCut } from './fingerAccessStep';

/** The pockets after the editor's Add finger access on one of them, or why it places no cut. */
export function fingerAccessCutouts(
  design: BinParams,
  pocketId: string,
  ids: { readonly id: string; readonly groupId: string }
): Result<Cutout[], string> {
  const pocket = design.cutouts.find((c) => c.id === pocketId);
  if (pocket === undefined) return err('The floor has no such pocket.');
  const blocked = fingerAccessBlockedReason(pocket);
  if (blocked === 'repeat') {
    return err(
      'A pocket with a repeat takes no finger access, as each copy would need its own. Remove the repeat, or add a slot with finger set for each copy.'
    );
  }
  if (blocked === 'shape') {
    return err(
      pocket.finger === undefined
        ? `A ${pocket.shape} pocket takes no finger access.`
        : 'This pocket is a finger cut itself.'
    );
  }
  const board = binBoard(design);
  const fill = Math.max(0, binDimensions(design).wallHeight - solidFillOffsetMm(design));
  const plan = planFingerAccess(pocket, board, fill);
  if (plan === null) {
    return err('The outline of this pocket is not at hand, so no side takes a finger cut.');
  }
  const finger = { ...plan, id: ids.id, zIndex: nextTopZIndexIn(design.cutouts) };
  if (isCutoutOffBoard(finger, board)) {
    return err(
      'No side of the pocket has room on the floor for a finger cut, which reaches 20 mm past the side. Move the pocket from the wall.'
    );
  }
  const list = withFingerCut(design.cutouts, pocketId, finger, ids.groupId);
  return list === null ? err('The floor has no such pocket.') : ok(list);
}
