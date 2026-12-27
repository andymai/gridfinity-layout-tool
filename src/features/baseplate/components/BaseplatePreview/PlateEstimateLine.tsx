import { useMemo } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { useSettingsStore } from '@/core/store/settings';
import { EstimateLine } from '@/shared/components/preview/bars/EstimateLine';
import {
  estimatePrintJobs,
  type ClosedMesh,
  type PrintJob,
} from '@/shared/printSettings/meshPrintVolume';
import type { ResolvedBaseplateParams } from '@/shared/types/bin';
import { useShownPlateParams } from '../../hooks/useShownPlateParams';
import { useBaseplatePageStore } from '../../store/baseplatePageStore';
import { directMeshWeighsRight } from '../../utils/previewComplexity';
import type { StackPreviewTower } from '../../utils/stackPreview';

interface MaybeMesh {
  readonly vertices: Float32Array | null;
  readonly indices: Uint32Array | null;
}

const isBuilt = (mesh: MaybeMesh | null): mesh is MaybeMesh & ClosedMesh =>
  mesh !== null && mesh.vertices !== null && mesh.indices !== null;

const towerJob = ({ mesh, copies, layers }: StackPreviewTower): PrintJob =>
  layers ? layers.map((layer) => ({ mesh: layer.mesh, copies: 1 })) : [{ mesh, copies }];

const screwPadMm = (params: ResolvedBaseplateParams): number => params.screwPadThicknessMm ?? 0;

interface PlateEstimateLineProps {
  readonly params: ResolvedBaseplateParams;
  /** Of a stack print, where the rails print apart, once for each copy of the plate. */
  readonly stack?: { readonly towers: readonly StackPreviewTower[]; readonly copies: number };
}

/** Each tower or piece prints by itself, and all rails together. */
export function PlateEstimateLine({ params, stack }: PlateEstimateLineProps) {
  const { mesh, pieceMeshes, marginMeshes, railCount, isSplit, splitExport, showsStandIn } =
    useBaseplatePageStore(
      useShallow((s) => ({
        mesh: s.generation.mesh,
        pieceMeshes: s.pieceMeshes,
        marginMeshes: s.marginMeshes,
        railCount: s.tiling?.margins.length ?? 0,
        isSplit: s.tiling?.isSplit ?? false,
        splitExport: s.splitExport,
        showsStandIn: s.showsStandIn,
      }))
    );
  const wholeParams = useShownPlateParams(false);
  const printSettings = useSettingsStore((s) => s.settings.printSettings);
  const { towers, copies = 1 } = stack ?? {};
  const estimate = useMemo(() => {
    const job = (meshes: readonly (MaybeMesh | null)[], times = 1): PrintJob =>
      meshes.filter(isBuilt).map((built) => ({ mesh: built, copies: times }));
    const pieces = pieceMeshes.map((piece) => piece.mesh);
    const plates = towers
      ? towers.map(towerJob)
      : (isSplit ? (splitExport ? pieces.map((piece) => [piece]) : [pieces]) : [[mesh]]).map(
          (print) => job(print)
        );
    const rails = job(
      marginMeshes.map((rail) => rail.mesh),
      copies
    );
    return estimatePrintJobs(
      [...plates, rails].filter((print) => print.length > 0),
      printSettings
    );
  }, [towers, copies, isSplit, splitExport, pieceMeshes, mesh, marginMeshes, printSettings]);
  if (showsStandIn && !directMeshWeighsRight(params)) return null;
  // The pieces on screen can have a floor under their screws that the plate in one piece has not.
  const exportsWhole = towers === undefined && isSplit && !splitExport;
  if (exportsWhole && screwPadMm(wholeParams) !== screwPadMm(params)) return null;
  // The rails come last, and a large plate can stay without them.
  if (marginMeshes.length < railCount) return null;
  return estimate.gramsFilament > 0 && <EstimateLine estimate={estimate} />;
}
