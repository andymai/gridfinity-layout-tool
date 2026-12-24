import { useMemo } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { useSettingsStore } from '@/core/store/settings';
import { EstimateLine } from '@/shared/components/preview/bars/EstimateLine';
import {
  estimatePrintJobs,
  type ClosedMesh,
  type PrintJob,
} from '@/shared/printSettings/meshPrintVolume';
import { useBaseplatePageStore } from '../../store/baseplatePageStore';
import type { StackPreviewTower } from '../../utils/stackPreview';

interface MaybeMesh {
  readonly vertices: Float32Array | null;
  readonly indices: Uint32Array | null;
}

const isBuilt = (mesh: MaybeMesh | null): mesh is MaybeMesh & ClosedMesh =>
  mesh !== null && mesh.vertices !== null && mesh.indices !== null;

const towerJob = ({ mesh, copies, layers }: StackPreviewTower): PrintJob =>
  layers ? layers.map((layer) => ({ mesh: layer.mesh, copies: 1 })) : [{ mesh, copies }];

/** The towers are for a stack. Otherwise each piece prints by itself, and all rails together. */
export function PlateEstimateLine({ towers }: { readonly towers?: readonly StackPreviewTower[] }) {
  const { mesh, pieceMeshes, marginMeshes, isSplit } = useBaseplatePageStore(
    useShallow((s) => ({
      mesh: s.generation.mesh,
      pieceMeshes: s.pieceMeshes,
      marginMeshes: s.marginMeshes,
      isSplit: s.tiling?.isSplit ?? false,
    }))
  );
  const printSettings = useSettingsStore((s) => s.settings.printSettings);
  const estimate = useMemo(() => {
    const once = (meshes: readonly (MaybeMesh | null)[]): PrintJob =>
      meshes.filter(isBuilt).map((built) => ({ mesh: built, copies: 1 }));
    const plates = towers
      ? towers.map(towerJob)
      : (isSplit ? pieceMeshes.map((piece) => piece.mesh) : [mesh]).map((plate) => once([plate]));
    const jobs = [...plates, once(marginMeshes.map((rail) => rail.mesh))];
    return estimatePrintJobs(
      jobs.filter((job) => job.length > 0),
      printSettings
    );
  }, [towers, isSplit, pieceMeshes, mesh, marginMeshes, printSettings]);
  return estimate.gramsFilament > 0 && <EstimateLine estimate={estimate} />;
}
