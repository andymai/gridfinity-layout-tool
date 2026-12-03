/**
 * WebGL alignment guide lines for the cutout editor.
 *
 * While cutouts move, a faint dashed line marks an edge or centre that is
 * close to lining up with another shape or the bin, and a solid line with a
 * small circle at each end marks one that lines up exactly.
 * World coordinates: mm, Y-up.
 */

import { useEffect, useMemo } from 'react';
import type { AlignmentGuide } from '../geometry';
import { disposeGuideLines, smartGuideLines } from './smartGuideLines';

interface SmartGuides3DProps {
  readonly guides: readonly AlignmentGuide[];
  readonly binWidth: number;
  readonly binDepth: number;
  readonly zoom: number;
}

export function SmartGuides3D({ guides, binWidth, binDepth, zoom }: SmartGuides3DProps) {
  const lines = useMemo(
    () => smartGuideLines(guides, binWidth, binDepth, zoom),
    [guides, binWidth, binDepth, zoom]
  );

  // <primitive> does not dispose what it is handed.
  useEffect(() => () => disposeGuideLines(lines), [lines]);

  return (
    <>
      {lines.map((line) => (
        <primitive key={line.uuid} object={line} />
      ))}
    </>
  );
}
