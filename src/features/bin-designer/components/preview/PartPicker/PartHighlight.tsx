import { useMemo } from 'react';
import type { Bound } from '@/shared/components/preview/parts/clippedSurface';
import { clippedSurface, within } from '@/shared/components/preview/parts/clippedSurface';
import { PartTint } from '@/shared/components/preview/parts/PartTint';
import type { ScreenRect } from '@/shared/components/preview/parts/placeBeside';
import { surfaceOutline } from '@/shared/components/preview/parts/surfaceOutline';
import type { BinPart } from '@/features/bin-designer/utils/partRegions';
import { partSurface } from '@/features/bin-designer/utils/partSurface';
import { partUnderPlate, seatedMesh } from '../LabelPlateMeshes/seatedPlate';
import { PREVIEW_Z_OFFSET } from '../LidMesh/lidAnchorZ';
import type { PickableBin, PickableBody } from './usePickableBin';

/** What a cut keeps of the parts on one body, where that body is drawn. */
function drawnSurface(
  { mesh, shift: [x, y] }: PickableBody,
  own: readonly BinPart[],
  parts: readonly BinPart[],
  cut: Bound | null
): Float32Array {
  const surface = partSurface(
    mesh,
    own,
    parts,
    cut && [cut[0], cut[1], cut[2], cut[3] + cut[0] * x + cut[1] * y]
  );
  if (x === 0 && y === 0) return surface;
  for (let i = 0; i < surface.length; i += 3) {
    surface[i] += x;
    surface[i + 1] += y;
  }
  return surface;
}

function joined(surfaces: readonly Float32Array[]): Float32Array {
  if (surfaces.length === 1) return surfaces[0];
  const all = new Float32Array(surfaces.reduce((sum, { length }) => sum + length, 0));
  let at = 0;
  for (const surface of surfaces) {
    all.set(surface, at);
    at += surface.length;
  }
  return all;
}

interface PartHighlightProps {
  readonly bin: PickableBin;
  readonly parts: readonly BinPart[];
  readonly color: string;
  readonly selected: boolean;
  readonly strong?: boolean;
  /** Where it shows, each time that the view draws. */
  readonly onPlace?: (place: ScreenRect) => void;
  /** What a cut keeps, in the frame of the whole bin. */
  readonly cut: Bound | null;
  /** How far the label plates are out of their sockets. */
  readonly plateSlideMm?: number;
}

/** Tints parts of the bin with the label plates that sit in them, and outlines them once selected. */
export function PartHighlight({
  bin,
  parts,
  color,
  selected,
  strong,
  cut,
  onPlace,
  plateSlideMm = 0,
}: PartHighlightProps) {
  const own = useMemo(
    () => joined(bin.bodies.map((body) => drawnSurface(body, parts, bin.parts, cut))),
    [bin, parts, cut]
  );
  // A plate hides the socket that it sits in.
  const plates = useMemo(
    () =>
      bin.plates.filter((plate) => {
        const under = partUnderPlate(plate, bin.parts);
        return under !== undefined && parts.includes(under);
      }),
    [bin, parts]
  );
  const slideMm = plates.length > 0 ? plateSlideMm : 0;
  const surface = useMemo(() => {
    const kept = within([[]], cut);
    const seated = plates.map((plate) => clippedSurface(seatedMesh(plate, slideMm), kept));
    return seated.length > 0 ? joined([own, ...seated]) : own;
  }, [own, plates, slideMm, cut]);
  // An opening has only the thickness of its wall to tint.
  const outlined = selected || parts.some(({ kind }) => kind === 'handle' || kind === 'wallCutout');
  const outline = useMemo(() => (outlined ? surfaceOutline(own) : null), [own, outlined]);
  return (
    <PartTint
      surface={surface}
      outline={outline}
      color={color}
      selected={selected}
      strong={strong}
      liftMm={PREVIEW_Z_OFFSET}
      onPlace={onPlace}
    />
  );
}
