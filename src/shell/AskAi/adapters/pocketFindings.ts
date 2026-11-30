import { CHECK_LIMITS } from '@/agent/contract';
import type { CheckCode, CheckFinding } from '@/agent/contract';
import { cutoutDepthShortfall } from '@/features/bin-designer/components/panel/CutoutsSection/cutoutDepthShortfall';
import {
  binBoard,
  offFloorIds,
} from '@/features/bin-designer/components/panel/CutoutsSection/packIntoBin';
import {
  checkPockets,
  type PocketIssueKind,
} from '@/features/bin-designer/components/panel/CutoutsSection/pocketChecks';
import type { BinParams, Cutout } from '@/features/bin-designer/types';
import { binDimensions, cutoutInterior } from '@/features/bin-designer/utils/binDimensions';
import { holdMeshOutlines, meshAssetOutlines } from '@/shared/generation/meshOutlines';
import { isMeshAssetRef } from '@/shared/generation/meshAsset';
import { loadMeshOutlines } from '@/shared/generation/meshRefs';

const CODES: Readonly<Record<PocketIssueKind, CheckCode>> = {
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
  /** Plastic left; for the lip, how far the cut reaches under it; for a short cut, the depth it misses. In mm. */
  readonly mm: number | null;
  /** A problem rather than a warning: the cuts meet, a cut breaks through the wall, or a pocket sits past the floor. */
  readonly through: boolean;
}

const NAME_MAX = 48;

const round = (mm: number): number => Math.round(mm * 100) / 100;

/**
 * The cutout editor's own pocket checks of a solid bin's floor, the pockets
 * that its board marks past the floor, and the cuts that the generator stops
 * short, as the workspace counts them. The lid's cutouts stay out.
 */
export function pocketFindings(params: BinParams): CheckFinding[] {
  if (!params.base.solid || params.cutouts.length === 0) return [];
  const byId = new Map(params.cutouts.map((c) => [c.id, c]));
  const found: Found[] = checkPockets(params.cutouts, params, binBoard(params)).map((issue) => ({
    code: CODES[issue.kind],
    ids: issue.ids,
    mm: issue.mm,
    through: issue.mm <= 0 && (issue.kind === 'merge' || issue.kind === 'wall'),
  }));
  // The checks read a model's pocket from its outline, which a ref keeps in its mesh file.
  for (const c of params.cutouts) {
    if (c.hidden === true || c.shape !== 'mesh') continue;
    const asset = c.meshId === undefined ? undefined : params.meshAssets?.[c.meshId];
    // An inline model can be kept with no outline: that gives the checks nothing either.
    const rings = meshAssetOutlines(asset);
    if (rings === undefined || !rings.some((ring) => ring.length >= 3)) {
      found.push({ code: 'pocketsUnchecked', ids: [c.id], mm: null, through: false });
    }
  }
  for (const id of offFloorIds(params)) {
    found.push({ code: 'pocketOffFloor', ids: [id], mm: null, through: true });
  }
  const { innerW, innerD } = cutoutInterior(params);
  const fill = Math.max(0, binDimensions(params).wallHeight - params.cutoutConfig.topOffset);
  for (const c of params.cutouts) {
    if (c.hidden === true) continue;
    const short = cutoutDepthShortfall(c, innerW, innerD, fill);
    if (short) {
      found.push({
        code: 'pocketCutShort',
        ids: [c.id],
        mm: short.requested - short.achievable,
        through: false,
      });
    }
  }
  const codes = [...new Set(found.map((f) => f.code))];
  return codes.map((code): CheckFinding => {
    const of = found.filter((f) => f.code === code);
    const measured = of.flatMap((f) => (f.mm === null ? [] : [f.mm]));
    // The lip reach and the missed depth grow worse as they grow; the plastic left shrinks.
    const worst =
      measured.length === 0
        ? undefined
        : code === 'pocketUnderLip' || code === 'pocketCutShort'
          ? Math.max(...measured)
          : Math.min(...measured);
    // A pair check names two pockets, so the count is the pockets, as the names list them.
    const ids = [...new Set(of.flatMap((f) => f.ids))];
    const names = ids.slice(0, CHECK_LIMITS.NAMES).map((id) => nameOf(byId.get(id), id));
    return {
      code,
      severity: of.some((f) => f.through) ? 'problem' : 'warning',
      count: ids.length,
      ...(worst === undefined ? {} : { mm: round(Math.max(0, worst)) }),
      names,
    };
  });
}

/**
 * Hold and load the outlines of the 3D models that the design's pockets cut,
 * as the editor does while it shows them; the returned function lets go.
 */
export async function holdPocketOutlines(params: BinParams): Promise<() => void> {
  const entries = Object.values(params.meshAssets ?? {});
  const release = holdMeshOutlines(entries.flatMap((e) => (isMeshAssetRef(e) ? [e.hash] : [])));
  try {
    await loadMeshOutlines(entries);
  } catch {
    // A file that is not on this device reads as pending; the findings name its pockets.
  }
  return release;
}

/** A pocket's label, or its id from read_my_cutouts, so the model can name it in a change. */
function nameOf(cutout: Cutout | undefined, id: string): string {
  const label = cutout?.label.trim() ?? '';
  return (label === '' ? id : label).slice(0, NAME_MAX);
}
