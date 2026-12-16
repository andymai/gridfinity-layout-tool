/**
 * 3D overhang extension for bins in the isometric preview.
 *
 * Renders decorative solid strips filling the space around each extended bin
 * (see `binOverhangStrips`). Kept separate from the merged bin geometry / cache /
 * transition pipeline so it can't regress it; the strip count is tiny (only
 * bins that actually extend). Deliberately does NOT gate on a configured
 * baseplate — an explicit "Expand to Fit" overhang exists independently of one.
 */

import { useEffect, useMemo } from 'react';
import * as THREE from 'three';
import { useShallow } from 'zustand/react/shallow';
import { useLayoutStore } from '@/core/store';
import { effectiveGridUnitMmY } from '@/core/types';
import type { BinId } from '@/core/types';
import type { BinRenderData } from '@/shared/hooks/useExplodedLayerView';
import { DEFAULT_BIN_PARAMS } from '@/shared/constants/bin';
import { useLinkedDesignKinds } from '@/shared/hooks/useLinkedDesignKinds';
import { designEntryFor } from '../LinkedBinMeshes/placement';
import type { DesignGeometryEntry } from '../LinkedBinMeshes/useDesignGeometries';
import { buildBinOverhangStrips } from './binOverhangStrips';
import type { OverhangStrip } from './binOverhangStrips';
import { overhangStripGeometry } from './overhangStripGeometry';

interface BinOverhangExtensionsProps {
  bins: readonly BinRenderData[];
  drawerWidth: number;
  drawerDepth: number;
  /** Resolved design meshes; a bin drawn with one hangs its strips from its body. */
  designGeometries: Map<BinId, DesignGeometryEntry>;
}

interface ColoredStrip extends OverhangStrip {
  readonly color: string;
  readonly opacity: number;
}

export function BinOverhangExtensions({
  bins,
  drawerWidth,
  drawerDepth,
  designGeometries,
}: BinOverhangExtensionsProps) {
  const { baseplateParams, heightUnitMm, lowProfileBase, gridUnitMm, gridUnitMmY } = useLayoutStore(
    useShallow((s) => ({
      baseplateParams: s.layout.baseplateParams,
      heightUnitMm: s.layout.heightUnitMm,
      lowProfileBase: s.layout.lowProfileBase,
      gridUnitMm: s.layout.gridUnitMm,
      gridUnitMmY: effectiveGridUnitMmY(s.layout),
    }))
  );
  const designKinds = useLinkedDesignKinds();

  const strips = useMemo<ColoredStrip[]>(() => {
    return bins.flatMap((bd) => {
      const linkedId = bd.bin.linkedDesignId;
      // A knife rest finds the entry of its block, whose body is another one.
      const entry = bd.bin.pairRole === 'rest' ? undefined : designEntryFor(bd, designGeometries);
      return buildBinOverhangStrips(
        {
          id: bd.bin.id,
          placed: bd.bin,
          z: bd.z,
          body: entry?.body ?? {
            baseMm: 0,
            heightMm: bd.height * gridUnitMm,
            wallThicknessMm: DEFAULT_BIN_PARAMS.wallThickness,
          },
          linkedKind: linkedId === undefined ? undefined : designKinds.get(linkedId),
        },
        {
          drawer: { width: drawerWidth, depth: drawerDepth },
          baseplateParams,
          heightUnitMm,
          lowProfileBase,
          gridUnitMm,
          gridUnitMmY,
        }
      ).map((s) => ({ ...s, color: bd.color, opacity: bd.opacity }));
    });
  }, [
    baseplateParams,
    heightUnitMm,
    lowProfileBase,
    gridUnitMm,
    gridUnitMmY,
    bins,
    drawerWidth,
    drawerDepth,
    designGeometries,
    designKinds,
  ]);

  if (strips.length === 0) return null;

  return (
    <>
      {strips.map((s) => (
        <OverhangStripMesh key={s.key} strip={s} />
      ))}
    </>
  );
}

function OverhangStripMesh({ strip }: { strip: ColoredStrip }) {
  const geometry = useMemo(() => overhangStripGeometry(strip), [strip]);
  useEffect(() => () => geometry.dispose(), [geometry]);
  return (
    <mesh geometry={geometry} position={[...strip.position]}>
      <meshStandardMaterial
        color={strip.color}
        roughness={0.4}
        metalness={0}
        transparent={strip.opacity < 1}
        opacity={strip.opacity}
        depthWrite={strip.opacity === 1}
        side={THREE.DoubleSide}
        emissive={strip.color}
        emissiveIntensity={0.15}
      />
    </mesh>
  );
}
