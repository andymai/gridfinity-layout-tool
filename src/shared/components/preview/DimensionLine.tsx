import { Line } from '@react-three/drei';
import { SceneText } from '@/shared/components/preview/SceneText';

type Vec3 = [number, number, number];
type Segment = [Vec3, Vec3];

interface DimensionLineProps {
  start: Vec3;
  end: Vec3;
  endCaps: [Segment, Segment];
  labelPos: Vec3;
  label: string;
  anchorX: 'center' | 'right';
  anchorY: 'top' | 'middle';
  rotation?: Vec3;
  color: string;
  fontSize: number;
  lineOpacity: number;
  textOpacity: number;
}

export function DimensionLine({
  start,
  end,
  endCaps,
  labelPos,
  label,
  anchorX,
  anchorY,
  rotation,
  color,
  fontSize,
  lineOpacity,
  textOpacity,
}: DimensionLineProps) {
  const lineProps = { color, lineWidth: 1, transparent: true, opacity: lineOpacity };
  return (
    <group>
      <Line points={[start, end]} {...lineProps} />
      <Line points={endCaps[0]} {...lineProps} />
      <Line points={endCaps[1]} {...lineProps} />
      <SceneText
        position={labelPos}
        fontSize={fontSize}
        color={color}
        fillOpacity={textOpacity}
        anchorX={anchorX}
        anchorY={anchorY}
        {...(rotation ? { rotation } : {})}
      >
        {label}
      </SceneText>
    </group>
  );
}
