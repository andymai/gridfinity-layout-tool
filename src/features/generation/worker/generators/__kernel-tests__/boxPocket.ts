import type { BinParams, Cutout } from '@/shared/types/bin';
import { unwrap } from '@/core/result';
import { buildSTLBuffer } from '@/shared/generation/export';
import { getManifoldModule } from '../../manifoldRuntime';
import { importMeshFromStl } from '../meshImport';

/** A 20 x 10 x 5 mm box as an imported STL, and the pocket that it cuts. */
export async function boxPocket(): Promise<Pick<BinParams, 'cutouts' | 'meshAssets'>> {
  const box = [
    ...[0, 2, 1, 0, 3, 2, 4, 5, 6, 4, 6, 7, 0, 1, 5, 0, 5, 4],
    ...[2, 3, 7, 2, 7, 6, 0, 4, 7, 0, 7, 3, 1, 2, 6, 1, 6, 5],
  ].flatMap((corner) => [
    [1, 2, 5, 6].includes(corner) ? 20 : 0,
    [2, 3, 6, 7].includes(corner) ? 10 : 0,
    corner > 3 ? 5 : 0,
  ]);
  const stl = buildSTLBuffer(new Float32Array(box), new Float32Array(box.length), 'tool');
  const { asset } = unwrap(
    await importMeshFromStl(stl, 'tool.stl', undefined, await getManifoldModule())
  );
  const pocket: Cutout = {
    id: 'mesh-1',
    shape: 'mesh',
    meshId: 'tool',
    x: 10,
    y: 10,
    width: asset.sizeMm.x,
    depth: asset.sizeMm.y,
    cutDepth: asset.sizeMm.z,
    rotation: 0,
    cornerRadius: 0,
    label: '',
    groupId: null,
  };
  return { cutouts: [pocket], meshAssets: { tool: asset } };
}
