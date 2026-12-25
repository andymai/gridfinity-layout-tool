import { useCallback } from 'react';
import type { ThreeElements } from '@react-three/fiber';
import type { BufferGeometry, Camera, Material, Scene, WebGLRenderer } from 'three';
import { Vector2 } from 'three';
import { edgeColorOn, seenThrough } from '@/shared/components/preview/modelLook';
import { usePreviewColors } from '@/shared/components/preview/usePreviewColors';
import { hexContrast } from '@/shared/utils/color';
import { plateEdgeStrength, pxPerMm } from './plateEdgeStrength';

const drawingSize = new Vector2();

type PlateEdgesProps = Omit<ThreeElements['lineSegments'], 'geometry' | 'onBeforeRender'> & {
  readonly geometry: BufferGeometry;
  readonly modelColor: string;
  readonly xray: boolean;
  readonly opacity?: number;
};

/**
 * The edge lines of a plate. Where they are closer to the backdrop's color than
 * the plate is, they fade as it gets small, so that its thin rails stay visible.
 */
export function PlateEdges({ modelColor, xray, opacity = 1, ...lines }: PlateEdgesProps) {
  const { canvasBg } = usePreviewColors();
  const shown = xray ? seenThrough(modelColor, canvasBg) : modelColor;
  const color = edgeColorOn(shown);
  const fades = hexContrast(color, canvasBg) < hexContrast(shown, canvasBg);

  const setOpacity = useCallback(
    (
      renderer: WebGLRenderer,
      _scene: Scene,
      camera: Camera,
      _geometry: BufferGeometry,
      material: Material
    ) => {
      const { y } = renderer.getDrawingBufferSize(drawingSize);
      material.opacity = opacity * (fades ? plateEdgeStrength(pxPerMm(camera, y)) : 1);
    },
    [opacity, fades]
  );

  return (
    <lineSegments renderOrder={1} {...lines} onBeforeRender={setOpacity}>
      {/* Always transparent: a material first drawn opaque ignores its opacity from then on. */}
      <lineBasicMaterial color={color} transparent />
    </lineSegments>
  );
}
