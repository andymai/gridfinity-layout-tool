import { CHECK_LIMITS } from '@/agent/contract';
import type { CheckCode, CheckFinding, FindingMember, MemberedFinding } from '@/agent/contract';
import { cutoutDepthShortfall } from '../components/panel/CutoutsSection/cutoutDepthShortfall';
import { checkSpacing } from '../components/panel/CutoutsSection/cutoutSpacing';
import { binBoard, offFloorIds } from '../components/panel/CutoutsSection/packIntoBin';
import { checkPockets, type PrintIssueKind } from '../components/panel/CutoutsSection/pocketChecks';
import type { BinParams, Cutout } from '../types';
import { isThroughCut, maxPocketDepthMm } from '@/shared/utils/cutoutDepth';
import { binDimensions, cutoutInterior } from '@/shared/utils/binDimensions';
import { meshAssetOutlines } from '@/shared/generation/meshOutlines';
import { planCutoutSocketsForParams } from '@/shared/utils/cutoutLabelSocketPlan';

const CODES: Readonly<Record<PrintIssueKind, CheckCode>> = {
  merge: 'pocketsMeet',
  thin: 'pocketThinWall',
  wall: 'pocketInWall',
  lip: 'pocketUnderLip',
  floor: 'pocketThinFloor',
  island: 'pocketThinIsland',
};

interface Found {
  readonly code: CheckCode;
  readonly ids: readonly string[];
  /** Plastic left or the gap; a reach under the lip, into a neighbour or past the wall line; the depth a short cut misses. In mm. */
  readonly mm: number | null;
  /** The unrounded reading, negated where a larger one is worse, so that two runs compare finer than the hundredths shown. */
  readonly margin: number | null;
  /** A problem rather than a warning: the cuts meet, a cut breaks through the wall, or a pocket sits past the floor. */
  readonly through: boolean;
}

const NAME_MAX = 48;

const GROWS_WORSE: ReadonlySet<CheckCode> = new Set([
  'pocketUnderLip',
  'pocketCutShort',
  'pocketsOverlap',
  'pocketPastWall',
]);

export const roundFindingMm = (mm: number): number => Math.round(mm * 100) / 100;

/**
 * The cutout editor's own pocket checks of a solid bin's floor, its keep-apart
 * rule, the pockets that its board marks past the floor, the cuts that the
 * generator stops short, and the label sockets that its plan skips, as the
 * workspace counts them. The lid's cutouts stay out.
 */
export function pocketFindings(params: BinParams): CheckFinding[] {
  return findingsOf(params, false).map((one) => one.finding);
}

/** {@link pocketFindings} with each pocket id in each finding, and its own margin. */
export function pocketFindingMembers(params: BinParams): MemberedFinding[] {
  return findingsOf(params, true);
}

function findingsOf(params: BinParams, withMembers: boolean): MemberedFinding[] {
  if (!params.base.solid || params.cutouts.length === 0) return [];
  const byId = new Map(params.cutouts.map((c) => [c.id, c]));
  const board = binBoard(params);
  const found: Found[] = checkPockets(params.cutouts, params, board).map((issue) => ({
    code: CODES[issue.kind],
    ids: issue.ids,
    mm: issue.mm,
    margin: GROWS_WORSE.has(CODES[issue.kind]) ? -issue.mm : issue.mm,
    through: issue.mm <= 0 && (issue.kind === 'merge' || issue.kind === 'wall'),
  }));
  // The gap is the reader's own rule, so a pair inside it is a warning, never a problem.
  for (const issue of checkSpacing(params.cutouts, params, board)) {
    const wall = issue.kind === 'apartWall';
    // Below zero, the gap is how far the outline reaches into its neighbour or past the wall line.
    const gap = roundFindingMm(issue.mm);
    const code =
      gap < 0
        ? wall
          ? 'pocketPastWall'
          : 'pocketsOverlap'
        : wall
          ? 'pocketNearWall'
          : 'pocketsTooClose';
    found.push({ code, ids: issue.ids, mm: Math.abs(gap), margin: issue.mm, through: false });
  }
  // The checks read a model's pocket from its outline, which a ref keeps in its mesh file.
  for (const c of params.cutouts) {
    if (c.hidden === true || c.shape !== 'mesh') continue;
    const asset = c.meshId === undefined ? undefined : params.meshAssets?.[c.meshId];
    // An inline model can be kept with no outline: that gives the checks nothing either.
    const rings = meshAssetOutlines(asset);
    if (rings === undefined || !rings.some((ring) => ring.length >= 3)) {
      found.push({
        code: 'pocketsUnchecked',
        ids: [c.id],
        mm: null,
        margin: null,
        through: false,
      });
    }
  }
  for (const id of offFloorIds(params)) {
    found.push({ code: 'pocketOffFloor', ids: [id], mm: null, margin: null, through: true });
  }
  const { innerW, innerD } = cutoutInterior(params);
  const fill = maxPocketDepthMm(params);
  for (const c of params.cutouts) {
    if (c.hidden === true || isThroughCut(c, params)) continue;
    const short = cutoutDepthShortfall(c, innerW, innerD, fill);
    if (short) {
      const missed = short.requested - short.achievable;
      found.push({
        code: 'pocketCutShort',
        ids: [c.id],
        mm: missed,
        margin: -missed,
        through: false,
      });
    }
  }
  const sockets = planCutoutSocketsForParams(
    params,
    innerW,
    innerD,
    binDimensions(params).wallHeight
  );
  for (const skip of sockets.skipped) {
    found.push({
      code: 'pocketSocketSkipped',
      ids: [skip.cutoutId],
      mm: null,
      margin: null,
      through: false,
    });
  }
  const codes = [...new Set(found.map((f) => f.code))];
  return codes.map((code): MemberedFinding => {
    const of = found.filter((f) => f.code === code);
    const measured = of.flatMap((f) => (f.mm === null ? [] : [f.mm]));
    // A reach and a missed depth grow worse as they grow; the plastic left shrinks.
    const worst =
      measured.length === 0
        ? undefined
        : GROWS_WORSE.has(code)
          ? measured.reduce((a, b) => Math.max(a, b))
          : measured.reduce((a, b) => Math.min(a, b));
    // A pair check names two pockets, so the count is the pockets, as the names list them.
    const ids = [...new Set(of.flatMap((f) => f.ids))];
    const names = ids.slice(0, CHECK_LIMITS.NAMES).map((id) => nameOf(byId.get(id), id));
    return {
      finding: {
        code,
        severity: of.some((f) => f.through) ? 'problem' : 'warning',
        count: ids.length,
        ...(worst === undefined ? {} : { mm: roundFindingMm(Math.max(0, worst)) }),
        names,
      },
      // Each member scans every finding of its code, which costs more than the checks on a
      // dense floor, so only /check builds them.
      members: withMembers ? ids.map((id) => memberOf(id, of)) : [],
    };
  });
}

function memberOf(id: string, of: readonly Found[]): FindingMember {
  const margins = of.flatMap((f) => (f.margin === null || !f.ids.includes(id) ? [] : [f.margin]));
  return margins.length === 0 ? { id } : { id, mm: margins.reduce((a, b) => Math.min(a, b)) };
}

/** A pocket's label, or its id from read_my_cutouts, so the model can name it in a change. */
function nameOf(cutout: Cutout | undefined, id: string): string {
  const label = cutout?.label.trim() ?? '';
  return (label === '' ? id : label).slice(0, NAME_MAX);
}
