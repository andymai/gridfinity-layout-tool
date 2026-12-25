import { useMemo, useState } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { useSettingsStore } from '@/core/store/settings';
import { useDisplayedDesigner } from '@/features/bin-designer/store/displayedDesign';
import type { BinParams } from '@/features/bin-designer/types';
import { pieceShifts } from '@/features/bin-designer/utils/explodeOffset';
import type { BinPart } from '@/features/bin-designer/utils/partRegions';
import { binParts } from '@/features/bin-designer/utils/partRegions';
import type { TaggedMesh } from '@/features/bin-designer/utils/partSurface';
import { splitPieceInBinFrame } from '@/features/bin-designer/utils/splitPieceFrame';
import { withSocketNozzle } from '@/shared/generation/socketNozzle';
import type { FaceGroupData, LabelPlateMeshData } from '@/shared/types/generation';
import { FeatureTag } from '@/shared/types/generation';

/** The bin, or one piece of a bin that prints in several. */
export interface PickableBody {
  readonly piece: string | null;
  /** In the frame of the whole bin. */
  readonly mesh: TaggedMesh;
  /** How far it stands from its place there, in mm. */
  readonly shift: readonly [x: number, y: number];
}

export interface PickableBin {
  readonly bodies: readonly PickableBody[];
  readonly parts: readonly BinPart[];
  /** What the meshes were built from. */
  readonly params: BinParams;
  readonly plates: readonly LabelPlateMeshData[];
}

const NO_PLATES: readonly LabelPlateMeshData[] = [];
const IN_PLACE = [0, 0] as const;

interface BuiltMesh {
  readonly vertices: Float32Array | null;
  readonly indices: Uint32Array | null;
  readonly faceGroups?: readonly FaceGroupData[] | null;
}

function bodyOf(
  { vertices, indices, faceGroups }: BuiltMesh,
  piece: string | null,
  shift: PickableBody['shift']
): readonly PickableBody[] {
  if (!vertices || !indices) return [];
  // A fast draft marks every face as unknown, which says no more than no tags.
  const tagged = faceGroups?.some(({ tag }) => tag !== FeatureTag.UNKNOWN) === true;
  return [{ piece, shift, mesh: { vertices, indices, faceGroups: tagged ? faceGroups : null } }];
}

/**
 * The design that `drawn` was built from. An edit changes the design at once and
 * the mesh later. Null while that design is not known: a build that was running at
 * the start may leave the mesh of an older design on screen until it is done.
 */
function useBuiltFrom(drawn: unknown, params: BinParams, building: boolean): BinParams | null {
  const [built, setBuilt] = useState({ drawn, params: building ? null : params });
  if (built.drawn !== drawn) setBuilt({ drawn, params });
  return built.params;
}

/** The bin on screen and its parts. `inPieces` is for a bin that shows as its printed pieces. */
export function usePickableBin(inPieces: boolean): PickableBin | null {
  const { mesh, pieces, apart, params, building, platesShown } = useDisplayedDesigner(
    useShallow((s) => ({
      mesh: s.generation.mesh,
      pieces: s.ui.splitPieceMeshes,
      apart: s.ui.splitViewMode === 'exploded',
      params: s.params,
      building: s.generation.status === 'generating',
      platesShown: s.ui.showLabelPlates,
    }))
  );
  // The nozzle decides how deep a label slot is, and whether there is room for it.
  const nozzleSizeMm = useSettingsStore((s) => s.settings.printSettings.nozzleSizeMm);
  const asBuilt = withSocketNozzle(params, nozzleSizeMm);
  // The pieces are cut after the whole bin is built, so each has a design of its own.
  const wholeFrom = useBuiltFrom(mesh, asBuilt, building);
  const piecesFrom = useBuiltFrom(pieces, asBuilt, building);
  const from = inPieces ? piecesFrom : wholeFrom;

  const bodies = useMemo(() => {
    if (!from) return [];
    if (!inPieces) return mesh ? bodyOf(mesh, null, IN_PLACE) : [];
    const shifts = pieceShifts(pieces, apart);
    return pieces.flatMap((entry, i) =>
      bodyOf(splitPieceInBinFrame(entry, from), entry.label, shifts[i])
    );
  }, [from, inPieces, mesh, pieces, apart]);
  const parts = useMemo(() => (from ? binParts(from) : []), [from]);
  const plates = (platesShown && mesh?.labelPlates?.plates) || NO_PLATES;

  return useMemo(
    () => (from && bodies.length > 0 ? { bodies, parts, params: from, plates } : null),
    [from, bodies, parts, plates]
  );
}
