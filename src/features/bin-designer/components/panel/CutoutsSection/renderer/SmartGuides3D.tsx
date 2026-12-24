/**
 * WebGL alignment guide lines for the cutout editor.
 *
 * While cutouts move, a faint dashed line marks an edge or centre that is
 * close to lining up with another shape or the bin, and a solid line with a
 * small circle at each end marks one that lines up exactly. A bracket with its
 * size in mm marks each space that matches another space in the row.
 * World coordinates: mm, Y-up.
 */

import { useEffect, useMemo } from 'react';
import { Html } from '@react-three/drei';
import type { AlignmentGuide } from '../geometry';
import { HTML_OVERLAY_Z_INDEX_RANGE } from './constants';
import { useHighlight } from './highlight';
import { disposeGuideLines, gapChips, smartGuideLines } from './smartGuideLines';

interface SmartGuides3DProps {
  readonly guides: readonly AlignmentGuide[];
  readonly binWidth: number;
  readonly binDepth: number;
  readonly zoom: number;
}

export function SmartGuides3D({ guides, binWidth, binDepth, zoom }: SmartGuides3DProps) {
  const { accent } = useHighlight();
  const lines = useMemo(
    () => smartGuideLines(guides, binWidth, binDepth, zoom, accent),
    [guides, binWidth, binDepth, zoom, accent]
  );
  const chips = useMemo(() => gapChips(guides, zoom), [guides, zoom]);

  // <primitive> does not dispose what it is handed.
  useEffect(() => () => disposeGuideLines(lines), [lines]);

  return (
    <>
      {lines.map((line) => (
        <primitive key={line.uuid} object={line} />
      ))}
      {chips.map((chip) => (
        <Html
          key={chip.key}
          position={[chip.at[0], chip.at[1], 0.1]}
          style={{ pointerEvents: 'none' }}
          zIndexRange={HTML_OVERLAY_Z_INDEX_RANGE}
        >
          {/* Html puts the chip's top-left corner on its point. */}
          <div
            className={`rounded bg-surface-elevated/80 px-1 text-micro font-mono text-accent whitespace-nowrap ${
              chip.side === 'above' ? '-translate-x-1/2 -translate-y-full' : '-translate-y-1/2'
            }`}
          >
            {chip.text}
          </div>
        </Html>
      ))}
    </>
  );
}
