import { useMemo } from 'react';
import { useShallow } from 'zustand/react/shallow';
import type { ResolvedBaseplateParams } from '@/shared/types/bin';
import type { PieceMeshEntry } from '../../store/baseplatePageStore';
import { useBaseplatePageStore } from '../../store/baseplatePageStore';
import type { PlateBody, PlateMesh, PlateSide } from '../../utils/plateParts';
import { PADDING, SIDES, cellsBody, pieceKey, railBody } from '../../utils/plateParts';
import { bodyParamsForDetach } from '../../utils/splitPlanner';
import { computePiecePlacement } from './pieceLayout';
import { railPosition } from './railPosition';

function meshOf({ vertices, indices, edgeVertices }: PieceMeshEntry['mesh']): PlateMesh | null {
  return vertices && indices && { vertices, indices, edgeVertices };
}

/** The meshes of the plate where they show, with what is where on them. */
export function usePlateBodies(params: ResolvedBaseplateParams): readonly PlateBody[] {
  const { mesh, isSplit, pieceMeshes, marginMeshes, splitViewMode } = useBaseplatePageStore(
    useShallow((s) => ({
      mesh: s.generation.mesh,
      isSplit: s.tiling?.isSplit ?? false,
      pieceMeshes: s.pieceMeshes,
      marginMeshes: s.marginMeshes,
      splitViewMode: s.splitViewMode,
    }))
  );

  return useMemo(() => {
    const { width, depth, gridUnitMm, gridUnitMmY = gridUnitMm } = params;
    const totalWidthMm = width * gridUnitMm;
    const totalDepthMm = depth * gridUnitMmY;
    const body = bodyParamsForDetach(params);
    const padded = (sides: Readonly<Record<PlateSide, boolean>>): readonly PlateSide[] =>
      SIDES.filter((side) => sides[side] && body[PADDING[side]] > 0);

    const pieceBody = (piece: PieceMeshEntry): PlateBody | null => {
      const of = meshOf(piece.mesh);
      if (!of) return null;
      const size = { totalWidthMm, totalDepthMm, gridUnitMm, gridUnitMmY };
      const { x, y, widthMm, depthMm } = computePiecePlacement(piece, { ...size, splitViewMode });
      const onPlate = computePiecePlacement(piece, { ...size, splitViewMode: 'assembled' });
      const isOuter = {
        left: piece.offsetX === 0,
        right: piece.offsetX + piece.widthUnits === width,
        front: piece.offsetY === 0,
        back: piece.offsetY + piece.depthUnits === depth,
      };
      return cellsBody(
        of,
        { x, y, turned: piece.placementRotationDeg === 180 },
        {
          ...{ key: pieceKey(piece.label), x, y, widthMm, depthMm },
          padded: padded(isOuter),
          seams: splitViewMode === 'assembled' ? SIDES.filter((side) => !isOuter[side]) : [],
        },
        { x: x - onPlate.x, y: y - onPlate.y }
      );
    };
    const wholeBody = (): PlateBody | null => {
      const of = mesh && meshOf(mesh);
      if (!of) return null;
      const home = { x: 0, y: 0 };
      return cellsBody(of, home, {
        ...{ key: 'grid', ...home, widthMm: totalWidthMm, depthMm: totalDepthMm },
        padded: padded({ left: true, right: true, front: true, back: true }),
      });
    };

    const rails = marginMeshes.map((rail) => {
      const of = meshOf(rail.mesh);
      return of && railBody(of, railPosition(rail, splitViewMode === 'exploded'), rail.side);
    });
    const plates = isSplit ? pieceMeshes.map(pieceBody) : [wholeBody()];
    return [...plates, ...rails].filter((body) => body !== null);
  }, [params, mesh, isSplit, pieceMeshes, marginMeshes, splitViewMode]);
}
