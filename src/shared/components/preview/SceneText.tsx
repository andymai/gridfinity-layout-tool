import { Suspense, type ComponentProps } from 'react';
import { Text } from '@react-three/drei';

export function SceneText(props: ComponentProps<typeof Text>) {
  return (
    <Suspense fallback={null}>
      <Text {...props} />
    </Suspense>
  );
}
