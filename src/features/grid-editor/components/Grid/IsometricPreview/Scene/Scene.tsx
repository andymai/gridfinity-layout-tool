import { useEffect, useRef, useImperativeHandle, forwardRef, useMemo, useState } from 'react';
import { OrbitControls, ContactShadows } from '@react-three/drei';
import { useThree } from '@react-three/fiber';
import { OrthographicCamera, Spherical, Vector3 } from 'three';
import type { Camera } from 'three';
import { useViewStore } from '@/core/store/view';
import { useLayoutStore } from '@/core/store/layout';
import { onRevealBin } from '@/shared/events/revealBin';
import { getRestingStack } from '@/shared/utils/restingStack';
import { usePrefersReducedMotion } from '@/shared/hooks/usePrefersReducedMotion';
import { calculateFitZoom, planBinFrame } from './frameBin';
import type { OrbitControls as OrbitControlsType } from 'three-stdlib';
import { FloorGrid } from '../FloorGrid';
import { FrontLabel } from '../FrontLabel';
import { AxisLabels } from '../AxisLabels';
import { DrawerDimensions } from '../DrawerDimensions';
import { ScaleIndicator } from '../ScaleIndicator';
import { BananaScale } from '../BananaScale';
import { useSettingsStore } from '@/core/store/settings';
import { useThreeColors } from '@/shared/hooks/useThemeEffect';

import { effectiveGridUnitMmY } from '@/core/types';
import type { FractionalEdge } from '@/core/types';
import { easeOutCubic } from '@/shared/utils/easing';

/** Outside-of-hook helper to keep the react-hooks immutability rule satisfied. */
function setOrthoZoom(ortho: OrthographicCamera, zoom: number): void {
  ortho.zoom = zoom;
  ortho.updateProjectionMatrix();
}

interface SceneProps {
  children: React.ReactNode;
  drawerWidth: number;
  drawerDepth: number;
  drawerHeight: number;
  gridUnitMm: number;
  gridUnitMmY: number;
  heightUnitMm: number;
  measuredHeightMm?: number;
  layoutName: string;
  isExpanded?: boolean;
  fractionalEdgeX?: FractionalEdge;
  fractionalEdgeY?: FractionalEdge;
}

export type CameraPreset = 'isometric' | 'front' | 'side';

export interface SceneHandle {
  resetView: () => void;
  setPreset: (preset: CameraPreset) => void;
}

const FRAME_DURATION_MS = 450;

interface FrameTargets {
  readonly camera: Camera;
  readonly controls: OrbitControlsType;
  readonly size: { width: number; height: number };
  readonly animationFrameRef: { current: number | null };
}

/**
 * Pans the orbit to a bin and zooms in on it, animated or at once. Reads the
 * bin, the drawer and the pitches from one layout snapshot: after a layout
 * switch the scene's props can still describe the layout that was open.
 * False when the bin is not on the grid of the open layout.
 */
function applyBinFrame(
  id: string,
  { camera, controls, size, animationFrameRef }: FrameTargets,
  animated: boolean
): boolean {
  const { layout } = useLayoutStore.getState();
  const bin = layout.bins.find((b) => b.id === id);
  const rest = bin && getRestingStack(layout.bins, layout.layers).bins.get(bin.id);
  if (!bin || !rest) return false;
  const frame = planBinFrame({
    bin,
    zStart: rest.zStart,
    drawer: layout.drawer,
    depthToGridScale: effectiveGridUnitMmY(layout) / layout.gridUnitMm,
    heightToGridScale: layout.heightUnitMm / layout.gridUnitMm,
    viewport: size,
    currentZoom: camera instanceof OrthographicCamera ? camera.zoom : null,
    currentTargetZ: controls.target.z,
    exploded: useViewStore.getState().isExplodedView,
  });
  const zoomTo = frame.zoom;
  const startTarget = controls.target.clone();
  const startPosition = camera.position.clone();
  const startZoom = camera instanceof OrthographicCamera ? camera.zoom : 1;
  const shift = new Vector3(...frame.target).sub(startTarget);
  const startTime = Date.now();
  const duration = animated ? FRAME_DURATION_MS : 0;
  if (animationFrameRef.current !== null) cancelAnimationFrame(animationFrameRef.current);
  const step = () => {
    const progress = duration === 0 ? 1 : Math.min((Date.now() - startTime) / duration, 1);
    const eased = easeOutCubic(progress);
    controls.target.copy(startTarget).addScaledVector(shift, eased);
    camera.position.copy(startPosition).addScaledVector(shift, eased);
    if (zoomTo !== null && camera instanceof OrthographicCamera) {
      camera.zoom = startZoom + (zoomTo - startZoom) * eased;
      camera.updateProjectionMatrix();
    }
    controls.update();
    animationFrameRef.current = progress < 1 ? requestAnimationFrame(step) : null;
  };
  step();
  return true;
}

/**
 * Main scene component with camera, lights, orbit controls, and environment.
 * Handles rotation sync with UI store and renders floor grid.
 */
export const Scene = forwardRef<SceneHandle, SceneProps>(
  (
    {
      children,
      drawerWidth,
      drawerDepth,
      drawerHeight,
      gridUnitMm,
      gridUnitMmY,
      heightUnitMm,
      measuredHeightMm,
      layoutName,
      isExpanded,
      fractionalEdgeX = 'end',
      fractionalEdgeY = 'end',
    },
    ref
  ) => {
    const showBananaScale = useSettingsStore((state) => state.settings.showBananaScale);
    const controlsRef = useRef<OrbitControlsType>(null);
    const colors = useThreeColors();
    const hasInitializedRef = useRef(false);
    const pendingFitZoomRef = useRef(false);
    const prevExpandedRef = useRef<boolean | undefined>(undefined);
    const prevSizeRef = useRef<{ width: number; height: number }>({ width: 0, height: 0 });
    const animationFrameRef = useRef<number | null>(null);
    const { camera, size } = useThree();
    const getThree = useThree((state) => state.get);
    /** The bin a reveal put the orbit on, until the user takes the view over. */
    const revealedRef = useRef<string | null>(null);
    const reducedMotion = usePrefersReducedMotion();

    const setIsometricRotation = useViewStore((state) => state.setIsometricRotation);

    // Calculate height-to-grid scale from user settings
    const heightToGridScale = heightUnitMm / gridUnitMm;
    // Depth-axis world scale for a non-square grid: 1 grid unit of depth is
    // `gridUnitMmY/gridUnitMm` world units, so a 42×22 drawer renders shallow.
    // Equals 1 for a square grid, leaving every existing preview unchanged.
    const depthToGridScale = gridUnitMmY / gridUnitMm;
    const scaledDepth = drawerDepth * depthToGridScale;

    // Calculate scene center for camera target
    const centerX = drawerWidth / 2;
    const centerY = scaledDepth / 2;
    const centerZ = (drawerHeight * heightToGridScale) / 2;

    // Calculate default camera position - front-right view so FRONT is at bottom-left
    const defaultCameraPosition = useMemo(() => {
      const maxDimension = Math.max(drawerWidth, scaledDepth);
      const cameraDistance = maxDimension * 0.8;
      return [
        centerX + cameraDistance,
        centerY - cameraDistance,
        centerZ + cameraDistance * 0.7,
      ] as [number, number, number];
    }, [drawerWidth, scaledDepth, centerX, centerY, centerZ]);

    // Calculate preset camera positions
    const cameraPresets = useMemo(() => {
      const maxDimension = Math.max(drawerWidth, scaledDepth);
      const distance = maxDimension * 0.8;

      return {
        isometric: [centerX + distance, centerY - distance, centerZ + distance * 0.7] as [
          number,
          number,
          number,
        ],
        front: [centerX, centerY - distance * 1.2, centerZ] as [number, number, number],
        side: [centerX + distance * 1.2, centerY, centerZ] as [number, number, number],
      };
    }, [drawerWidth, scaledDepth, centerX, centerY, centerZ]);

    // Set camera up vector to Z-up and position to default view (only on initial mount)
    useEffect(() => {
      if (hasInitializedRef.current) return;
      camera.up.set(0, 0, 1);
      camera.position.set(...defaultCameraPosition);
      camera.updateProjectionMatrix();
    }, [camera, defaultCameraPosition]);

    // Track expand/collapse changes - schedule a fit zoom for when size updates
    useEffect(() => {
      const wasExpanded = prevExpandedRef.current;
      const expandedChanged = wasExpanded !== undefined && wasExpanded !== isExpanded;

      if (expandedChanged) {
        pendingFitZoomRef.current = true;
      }

      prevExpandedRef.current = isExpanded;
    }, [isExpanded]);

    // Apply fit zoom when:
    // - Initial mount (first time we have valid size)
    // - Size changes after expand/collapse (pendingFitZoom is set)
    useEffect(() => {
      if (!(camera instanceof OrthographicCamera)) return;
      if (size.width === 0 || size.height === 0) return;

      const prevSize = prevSizeRef.current;
      const sizeChanged = prevSize.width !== size.width || prevSize.height !== size.height;
      const isInitialMount = !hasInitializedRef.current;
      const shouldFitZoom = isInitialMount || (sizeChanged && pendingFitZoomRef.current);

      if (shouldFitZoom) {
        const fitZoom = calculateFitZoom(
          drawerWidth,
          scaledDepth,
          drawerHeight,
          heightToGridScale,
          size.width,
          size.height
        );
        setOrthoZoom(camera, fitZoom);
        hasInitializedRef.current = true;
        pendingFitZoomRef.current = false;
      }

      prevSizeRef.current = { width: size.width, height: size.height };
    }, [size, camera, drawerWidth, scaledDepth, drawerHeight, heightToGridScale]);

    // Track rotation in ref during interaction (no React re-renders)
    const rotationRef = useRef(0);
    // Track if user is interacting (for shadow optimization)
    const [isInteracting, setIsInteracting] = useState(false);

    // Start interaction - pause shadows for performance
    const handleStart = () => {
      // A drag or wheel takes over from a reveal or preset still in flight.
      revealedRef.current = null;
      if (animationFrameRef.current !== null) {
        cancelAnimationFrame(animationFrameRef.current);
        animationFrameRef.current = null;
      }
      setIsInteracting(true);
    };

    // Handle rotation changes - just update ref, don't trigger React re-renders
    const handleChange = () => {
      if (!controlsRef.current) return;
      rotationRef.current = controlsRef.current.getAzimuthalAngle();
    };

    // Sync rotation to Zustand and resume shadows when interaction ends
    const handleEnd = () => {
      const degrees = (rotationRef.current * 180) / Math.PI;
      setIsometricRotation(degrees);
      setIsInteracting(false);
    };

    // Expose reset function and preset setter to parent
    useImperativeHandle(
      ref,
      () => ({
        resetView: () => {
          revealedRef.current = null;
          // Reset camera position to default front-right view
          camera.position.set(...defaultCameraPosition);
          controlsRef.current?.target.set(centerX, centerY, centerZ);
          controlsRef.current?.update();
          setIsometricRotation(0);
        },
        setPreset: (preset: CameraPreset) => {
          revealedRef.current = null;
          const target = new Vector3(centerX, centerY, centerZ);
          const targetPosition = new Vector3(...cameraPresets[preset]);
          const startPosition = camera.position.clone();
          // A reveal leaves the orbit on a bin; the presets look at the drawer.
          const startLook = controlsRef.current?.target.clone() ?? target.clone();

          // Convert to spherical coordinates for smooth arc interpolation
          const startSpherical = new Spherical().setFromVector3(startPosition.clone().sub(target));
          const targetSpherical = new Spherical().setFromVector3(
            targetPosition.clone().sub(target)
          );

          const duration = 500; // ms - slightly longer for smoother feel
          const startTime = Date.now();

          // Cancel any existing animation
          if (animationFrameRef.current !== null) {
            cancelAnimationFrame(animationFrameRef.current);
          }

          const animate = () => {
            const elapsed = Date.now() - startTime;
            const progress = Math.min(elapsed / duration, 1);

            // Smooth ease-out cubic for natural deceleration
            const eased = easeOutCubic(progress);

            // Interpolate in spherical coordinates for smooth arc
            const currentSpherical = new Spherical(
              startSpherical.radius + (targetSpherical.radius - startSpherical.radius) * eased,
              startSpherical.phi + (targetSpherical.phi - startSpherical.phi) * eased,
              startSpherical.theta + (targetSpherical.theta - startSpherical.theta) * eased
            );

            // Convert back to Cartesian and apply
            const newPosition = new Vector3().setFromSpherical(currentSpherical).add(target);
            camera.position.copy(newPosition);
            const look = startLook.clone().lerp(target, eased);
            controlsRef.current?.target.copy(look);
            camera.lookAt(look);

            if (progress < 1) {
              animationFrameRef.current = requestAnimationFrame(animate);
            } else {
              animationFrameRef.current = null;
              // Sync controls with final camera state
              controlsRef.current?.update();
              const angle = controlsRef.current?.getAzimuthalAngle() ?? 0;
              const degrees = (angle * 180) / Math.PI;
              setIsometricRotation(degrees);
            }
          };

          animate();
        },
      }),
      [
        defaultCameraPosition,
        cameraPresets,
        camera,
        centerX,
        centerY,
        centerZ,
        setIsometricRotation,
      ]
    );

    // The orbit target is owned here, not by an OrbitControls prop: a reveal
    // puts it on a bin, and when the drawer changes (a resize, or the layout
    // switch that Find makes) the revealed bin keeps it. Without a revealed bin
    // it follows the drawer centre. A drag, a preset or a reset ends the reveal.
    useEffect(
      () =>
        onRevealBin('preview', (id) => {
          const controls = controlsRef.current;
          if (!controls) return;
          revealedRef.current = id;
          applyBinFrame(id, { camera, controls, size, animationFrameRef }, !reducedMotion);
        }),
      [camera, size, reducedMotion]
    );

    useEffect(() => {
      const controls = controlsRef.current;
      if (!controls) return;
      const { camera: current, size: viewport } = getThree();
      const revealed = revealedRef.current;
      const kept =
        revealed !== null &&
        applyBinFrame(
          revealed,
          { camera: current, controls, size: viewport, animationFrameRef },
          false
        );
      if (kept) return;
      revealedRef.current = null;
      controls.target.set(centerX, centerY, centerZ);
      controls.update();
    }, [centerX, centerY, centerZ, getThree]);

    // Cleanup animation frame on unmount
    useEffect(() => {
      return () => {
        if (animationFrameRef.current !== null) {
          cancelAnimationFrame(animationFrameRef.current);
        }
      };
    }, []);

    return (
      <>
        {/* Orbit controls with full 3D rotation, zoom, and pan */}
        <OrbitControls
          ref={controlsRef}
          makeDefault
          enablePan={true}
          enableZoom={true}
          onStart={handleStart}
          onChange={handleChange}
          onEnd={handleEnd}
        />

        {/* Hemisphere light - sky color from above, dark ground bounce from below
          Creates natural shadowing where interiors facing down get darker */}
        <hemisphereLight args={['#ffffff', colors.groundBounce, 0.65]} />

        {/* Key light - main directional for depth and shadows */}
        <directionalLight position={[-4, 6, 7]} intensity={0.85} color="#fff8f0" />

        {/* Fill light - subtle cool light from opposite side to prevent pitch black */}
        <directionalLight position={[4, -4, 3]} intensity={0.15} color="#e0e8ff" />

        {/* Contact shadows for ground connection - paused during interaction for performance */}
        <ContactShadows
          position={[centerX, centerY, 0.01]}
          opacity={0.2}
          scale={Math.max(drawerWidth, scaledDepth) * 1.2}
          blur={3.5}
          far={drawerHeight * heightToGridScale}
          resolution={128}
          color="#000000"
          frames={isInteracting ? 0 : Infinity}
        />

        {/* Geometry (floor grid + bins) is compressed on the depth axis for a
            non-square grid. Annotations stay outside this group and scale their
            Y positions directly, so their glyphs/ticks never squash. */}
        <group scale={[1, depthToGridScale, 1]}>
          <FloorGrid
            width={drawerWidth}
            depth={drawerDepth}
            fractionalEdgeX={fractionalEdgeX}
            fractionalEdgeY={fractionalEdgeY}
          />
          {/* Bins */}
          {children}
        </group>

        <AxisLabels
          width={drawerWidth}
          depth={drawerDepth}
          depthScale={depthToGridScale}
          fractionalEdgeX={fractionalEdgeX}
          fractionalEdgeY={fractionalEdgeY}
        />
        <FrontLabel drawerWidth={drawerWidth} label={layoutName} />

        {/* Architectural dimension lines and scale indicator */}
        <DrawerDimensions
          width={drawerWidth}
          depth={drawerDepth}
          height={drawerHeight}
          gridUnitMm={gridUnitMm}
          gridUnitMmY={gridUnitMmY}
          depthScale={depthToGridScale}
          heightUnitMm={heightUnitMm}
          measuredHeightMm={measuredHeightMm}
        />
        <ScaleIndicator gridUnitMm={gridUnitMm} drawerDepth={scaledDepth} />
        {showBananaScale && <BananaScale drawerDepth={scaledDepth} gridUnitMm={gridUnitMm} />}
      </>
    );
  }
);
