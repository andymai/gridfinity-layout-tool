/**
 * Multi-piece Three.js renderer for split baseplates.
 *
 * Positions each piece at its grid offset in assembled mode, or adds
 * explode gaps between pieces in exploded mode for visual clarity.
 * Each piece supports hover/click interaction
 * that syncs with the panel mini-map via the page store.
 */

import { IN_PICTURES } from '@/shared/components/preview/cutView/viewAids';
import { useEffect, useMemo } from 'react';
import { useThree } from '@react-three/fiber';
import { Text } from '@react-three/drei';
import * as THREE from 'three';
import { useShallow } from 'zustand/react/shallow';
import { GRIDFINITY_SPEC } from '@/shared/printSettings/gridfinityGeometry';
import { useBaseplatePageStore } from '../../store/baseplatePageStore';
import {
  MESH_MATERIAL_PROPS,
  EDGE_MATERIAL_PROPS,
  PREVIEW_EMISSIVE_INTENSITY,
  desaturateColor,
} from './materialProps';
import { useMeshGeometry } from './useMeshGeometry';
import { pieceHitBox } from './pieceHitBox';
import { usePiecePointer } from './usePiecePointer';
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
  readonly pickable: boolean;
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
  pickable,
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

  const pointer = usePiecePointer(entry.label, pickable);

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

  const { widthMm, depthMm } = placement;
  const { vertices } = entry.mesh;
  const hitBox = useMemo(
    () => vertices && pieceHitBox(vertices, widthMm, depthMm),
    [vertices, widthMm, depthMm]
  );

  useEffect(() => {
    return () => {
      hitBox?.dispose();
    };
  }, [hitBox]);

  if (!geometry || !hitBox) return null;

  const { x, y } = placement;

  // 180°-rotated placement keeps a single canonical mesh shared between
  // opposite-corner pieces (preferIdenticalPieces). Rotation is around the
  // piece center, applied via the inner group so the outer group still owns
  // the world translation and the hit box stays axis-aligned for the picker.
  const rotZ = entry.placementRotationDeg === 180 ? Math.PI : 0;

  return (
    <group position={[x, y, 0.1]}>
      <mesh geometry={hitBox} {...pointer}>
        <meshBasicMaterial visible={false} side={THREE.DoubleSide} />
      </mesh>
      <group rotation={[0, 0, rotZ]}>
        <mesh geometry={geometry}>
          <meshStandardMaterial
            {...MESH_MATERIAL_PROPS}
            color={displayColor}
            emissive={displayColor}
            emissiveIntensity={emissiveIntensity}
            flatShading={!hasPrecomputedNormals}
            wireframe={wireframe}
            transparent={isDimmed || xray}
            opacity={xray ? (isDimmed ? 0.55 * XRAY_OPACITY : XRAY_OPACITY) : isDimmed ? 0.55 : 1}
            depthWrite={!xray}
          />
        </mesh>
        {edgesGeometry && (
          <lineSegments
            visible={!wireframe}
            userData={IN_PICTURES}
            geometry={edgesGeometry}
            renderOrder={1}
          >
            <lineBasicMaterial {...EDGE_MATERIAL_PROPS} />
          </lineSegments>
        )}
      </group>
      {splitViewMode === 'exploded' && (
        <Text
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
        </Text>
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
  readonly pickable?: boolean;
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
  pickable = true,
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
          pickable={pickable}
          tinted={tinted}
        />
      ))}
    </>
  );
}
