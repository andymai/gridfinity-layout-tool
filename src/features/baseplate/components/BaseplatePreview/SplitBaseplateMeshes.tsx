/**
 * Multi-piece Three.js renderer for split baseplates.
 *
 * Positions each piece at its grid offset in assembled mode, or adds
 * explode gaps between pieces in exploded mode for visual clarity.
 * The piece under the pointer in the panel's mini-map lights up here.
 */

import { IN_PICTURES } from '@/shared/components/preview/cutView/viewAids';
import { glowOf } from '@/shared/components/preview/modelLook';
import { useEffect, useMemo } from 'react';
import { useThree } from '@react-three/fiber';
import { SceneText } from '@/shared/components/preview/SceneText';
import { useShallow } from 'zustand/react/shallow';
import { GRIDFINITY_SPEC } from '@/shared/printSettings/gridfinityGeometry';
import { useBaseplatePageStore } from '../../store/baseplatePageStore';
import { MESH_MATERIAL_PROPS, PREVIEW_EMISSIVE_INTENSITY, desaturateColor } from './materialProps';
import { PlateEdges } from './PlateEdges';
import { useMeshGeometry } from './useMeshGeometry';
import { computePiecePlacement } from './pieceLayout';
import { usePreviewColors } from '@/shared/components/preview/usePreviewColors';
import { useSettingsStore } from '@/core/store';
import type { PieceMeshEntry, SplitViewMode } from '../../store/baseplatePageStore';

/** Face opacity when xray mode is enabled (matches BaseplateMesh). */
const XRAY_OPACITY = 0.3;

interface PieceMeshProps {
  readonly entry: PieceMeshEntry;
  readonly totalWidthMm: number;
  readonly totalDepthMm: number;
  readonly gridUnitMm: number;
  readonly gridUnitMmY: number;
  readonly splitViewMode: SplitViewMode;
  readonly hoveredPieceLabel: string | null;
  readonly selectedPieceLabel: string | null;
  readonly isPreview: boolean;
  readonly xray: boolean;
  readonly wireframe: boolean;
  readonly tinted: boolean;
}

/** Renders a single piece mesh with position offset, color, and interaction. */
function PieceMesh({
  entry,
  totalWidthMm,
  totalDepthMm,
  gridUnitMm,
  gridUnitMmY,
  splitViewMode,
  hoveredPieceLabel,
  selectedPieceLabel,
  isPreview,
  xray,
  wireframe,
  tinted,
}: PieceMeshProps) {
  const { invalidate } = useThree();
  const colors = usePreviewColors();
  const filamentColor = useSettingsStore((s) => s.settings.baseplateFilamentColor);
  const displayColor = useMemo(
    // Smooth normals + edge wireframes pull the preview close to BREP-quality,
    // so it takes a strong desaturation to keep the "draft" affordance legible.
    () => (isPreview ? desaturateColor(filamentColor, 0.7) : filamentColor),
    [filamentColor, isPreview]
  );
  const emissiveIntensity = isPreview
    ? PREVIEW_EMISSIVE_INTENSITY
    : MESH_MATERIAL_PROPS.emissiveIntensity;

  const { geometry, edgesGeometry, hasPrecomputedNormals } = useMeshGeometry(entry.mesh);

  const activePiece = hoveredPieceLabel ?? selectedPieceLabel;
  const isActive = entry.label === activePiece;
  // Dim non-active pieces only while hovering — when no pointer is over any
  // piece, every piece renders at full brightness.
  const isDimmed = !tinted && hoveredPieceLabel !== null && !isActive;

  useEffect(() => {
    if (geometry) invalidate();
  }, [geometry, invalidate]);

  // Single source of truth for placement + footprint. Depth uses the Y pitch so
  // pieces collapse without a residual per-row gap on non-square grids.
  const placement = computePiecePlacement(entry, {
    totalWidthMm,
    totalDepthMm,
    gridUnitMm,
    gridUnitMmY,
    splitViewMode,
  });

  if (!geometry) return null;

  const { x, y } = placement;

  // 180°-rotated placement keeps a single canonical mesh shared between
  // opposite-corner pieces (preferIdenticalPieces). Rotation is around the
  // piece center, applied via the inner group so the outer group still owns
  // the world translation and the hit box stays axis-aligned for the picker.
  const rotZ = entry.placementRotationDeg === 180 ? Math.PI : 0;

  return (
    <group position={[x, y, 0.1]}>
      <group rotation={[0, 0, rotZ]}>
        <mesh geometry={geometry}>
          <meshStandardMaterial
            {...MESH_MATERIAL_PROPS}
            color={displayColor}
            emissive={glowOf(displayColor, emissiveIntensity)}
            emissiveIntensity={emissiveIntensity}
            flatShading={!hasPrecomputedNormals}
            wireframe={wireframe}
            transparent={isDimmed || xray}
            opacity={xray ? (isDimmed ? 0.55 * XRAY_OPACITY : XRAY_OPACITY) : isDimmed ? 0.55 : 1}
            depthWrite={!xray}
          />
        </mesh>
        {edgesGeometry && (
          <PlateEdges
            visible={!wireframe}
            userData={IN_PICTURES}
            geometry={edgesGeometry}
            modelColor={displayColor}
            xray={xray}
          />
        )}
      </group>
      {splitViewMode === 'exploded' && (
        <SceneText
          position={[0, 0, GRIDFINITY_SPEC.BASEPLATE_HEIGHT + 3]}
          fontSize={5}
          color={colors.labelColor}
          fillOpacity={isActive ? 1 : 0.6}
          anchorX="center"
          anchorY="middle"
          outlineWidth={0.3}
          outlineColor={colors.gradientBottom}
          renderOrder={2}
          raycast={() => null}
        >
          {entry.label}
        </SceneText>
      )}
    </group>
  );
}

interface SplitBaseplateMeshesProps {
  readonly totalWidthUnits: number;
  readonly totalDepthUnits: number;
  readonly gridUnitMm: number;
  readonly gridUnitMmY: number;
  readonly isPreview?: boolean;
  readonly xray?: boolean;
  readonly wireframe?: boolean;
  /** Off while something else takes the clicks on the plate. */
  /** A tint shows the piece under the pointer, so the others stay as they are. */
  readonly tinted?: boolean;
}

/**
 * Renders all pieces of a split baseplate with assembled or exploded positioning.
 */
export function SplitBaseplateMeshes({
  totalWidthUnits,
  totalDepthUnits,
  gridUnitMm,
  gridUnitMmY,
  isPreview = false,
  xray = false,
  wireframe = false,
  tinted = false,
}: SplitBaseplateMeshesProps) {
  const { pieceMeshes, splitViewMode, hoveredPieceLabel, selectedPieceLabel } =
    useBaseplatePageStore(
      useShallow((s) => ({
        pieceMeshes: s.pieceMeshes,
        splitViewMode: s.splitViewMode,
        hoveredPieceLabel: s.hoveredPieceLabel,
        selectedPieceLabel: s.selectedPieceLabel,
      }))
    );

  const totalWidthMm = totalWidthUnits * gridUnitMm;
  const totalDepthMm = totalDepthUnits * gridUnitMmY;

  return (
    <>
      {pieceMeshes.map((entry) => (
        <PieceMesh
          key={entry.label}
          entry={entry}
          totalWidthMm={totalWidthMm}
          totalDepthMm={totalDepthMm}
          gridUnitMm={gridUnitMm}
          gridUnitMmY={gridUnitMmY}
          splitViewMode={splitViewMode}
          hoveredPieceLabel={hoveredPieceLabel}
          selectedPieceLabel={selectedPieceLabel}
          isPreview={isPreview}
          xray={xray}
          wireframe={wireframe}
          tinted={tinted}
        />
      ))}
    </>
  );
}
