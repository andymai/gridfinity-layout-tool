import { useMemo } from 'react';
import type { ThreeEvent } from '@react-three/fiber';
import { GizmoHelper, GizmoViewcube } from '@react-three/drei';
import type { GizmoHelperProps } from '@react-three/drei';
import { useTranslation } from '@/i18n';
import { endsDrag } from '@/shared/components/preview/pointerTravel';
import { useThreeColors } from '@/shared/hooks/useThreeColors';
import type { CameraView } from '@/shared/utils/cameraPresets';
import { VIEW_CUBE_MARGIN } from './viewCubePlace';
import { viewOfCube } from './viewOfCube';

/** As large as the longest name of a side fits on its face. */
const LABEL_FONT = '600 24px Inter, Arial, sans-serif';

/** Else a press on the cube also takes hold of the cut's arrow behind it. */
const keepPress = (e: ThreeEvent<PointerEvent>): void => e.stopPropagation();

interface ViewCubeProps extends Pick<GizmoHelperProps, 'alignment' | 'margin'> {
  readonly onView: (view: CameraView) => void;
}

/**
 * Turns with the camera, and turns the camera when clicked. GizmoHelper draws it in
 * a scene of its own. A render of the main scene lacks it, and so wipes it off the
 * canvas until the next frame, while a copy of the canvas has it.
 */
export function ViewCube({
  onView,
  alignment = 'bottom-right',
  margin = VIEW_CUBE_MARGIN,
}: ViewCubeProps) {
  const colors = useThreeColors();
  const t = useTranslation();
  // The order of a box's materials, in a scene whose up is z.
  const faces = useMemo(
    () => [
      t('workshop.cube.right'),
      t('workshop.cube.left'),
      t('workshop.cube.back'),
      t('workshop.cube.front'),
      t('workshop.cube.top'),
      t('workshop.cube.bottom'),
    ],
    [t]
  );
  const click = (e: ThreeEvent<MouseEvent>): null => {
    e.stopPropagation();
    // A drag that starts on the cube turns the model by hand.
    if (!endsDrag(e)) onView(viewOfCube(e));
    return null;
  };
  return (
    <GizmoHelper alignment={alignment} margin={margin}>
      <group onPointerDown={keepPress}>
        <GizmoViewcube
          faces={faces}
          font={LABEL_FONT}
          color={colors.viewCubeFace}
          hoverColor={colors.viewCubeHover}
          textColor={colors.viewCubeText}
          strokeColor={colors.viewCubeStroke}
          opacity={0.92}
          onClick={click}
        />
      </group>
    </GizmoHelper>
  );
}
