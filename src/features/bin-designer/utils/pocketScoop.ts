import { pocketScoop } from '@/agent/contract';
import { err, ok } from '@/core/result';
import type { Result } from '@/core/result';
import { isThroughCut } from '@/shared/utils/cutoutDepth';
import { trapezoidEnds } from '@/shared/utils/cutoutTrapezoid';
import { fingerBottom } from '@/shared/utils/fingerAccess';
import { DEFAULT_SCOOP_EDGES } from '../types';
import type { BinParams, Cutout } from '../types';

const round = (value: number): number => Math.round(value * 100) / 100;

/** The update that the scoop controls of the inspector write, within the limit of their fields. */
export function scoopPatch(
  pocket: Cutout,
  value: unknown,
  design: BinParams
): Result<Partial<Cutout>, string> {
  if (pocket.shape === 'mesh' || pocket.shape === 'text') {
    return err(`A ${pocket.shape} pocket takes no scoop.`);
  }
  if (isThroughCut(pocket, design)) return err('A pocket that cuts through has no floor to scoop.');
  if (fingerBottom(pocket) === 'curved') {
    return err('A finger cut with a curved floor is all scoop. Set finger to flat first.');
  }
  const parsed = pocketScoop.safeParse(value);
  if (!parsed.success) {
    const issue = parsed.error.issues.at(0);
    return err(`scoop ${issue?.path.join('.') ?? ''}: ${issue?.message ?? 'not a scoop'}`);
  }
  const asked = parsed.data;
  const ends = pocket.shape === 'trapezoid' ? trapezoidEnds(pocket) : null;
  const across = ends ? Math.min(ends.top, ends.bottom) : pocket.width;
  const max = Math.min(pocket.cutDepth, Math.min(across, pocket.depth) / 2);
  const most = typeof asked === 'number' ? asked : Math.max(asked.w, asked.d);
  if (most > max) {
    return err(
      `The scoop of this pocket is ${round(Math.max(0, max))} mm at most: its depth, or half of its short side.`
    );
  }
  if (typeof asked === 'number') return ok({ scoopRadiusW: asked, scoopRadiusD: asked });
  if (pocket.shape !== 'rectangle') {
    return err(`A ${pocket.shape} pocket takes one scoop radius, as a number.`);
  }
  if (asked.edges === undefined) return ok({ scoopRadiusW: asked.w, scoopRadiusD: asked.d });
  if (pocket.groupId !== null) return err('A pocket in a group takes no scoop edges.');
  return ok({
    scoopRadiusW: asked.w,
    scoopRadiusD: asked.d,
    scoopEdges: { ...(pocket.scoopEdges ?? DEFAULT_SCOOP_EDGES), ...asked.edges },
  });
}
