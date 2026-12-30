import { beforeEach, describe, expect, it, vi } from 'vitest';
import { PerspectiveCamera, Raycaster } from 'three';
import { BinAxisLabels } from '@/shared/components/preview/BinAxisLabels';
import { BinNameLabel } from '@/shared/components/preview/BinNameLabel';
import { DimensionLine } from '@/shared/components/preview/DimensionLine';
import {
  createMeasureStore,
  useMeasureControl,
} from '@/shared/components/preview/measure/measureStore';
import { MeasureTool } from '@/shared/components/preview/measure/MeasureTool/MeasureTool';
import { expectPageStaysWhileFontLoads } from '@/test/suspendedText';
import { resetAllStores } from '@/test/testUtils';

vi.mock('@react-three/drei', async () => ({
  Line: () => <div data-testid="line" />,
  Text: (await import('@/test/suspendedText')).SuspendedText,
}));

vi.mock('@react-three/fiber', () => ({
  useFrame: () => {},
  useThree: () => ({
    camera: new PerspectiveCamera(),
    gl: { domElement: document.createElement('canvas') },
    size: { width: 800, height: 600 },
    invalidate: () => {},
    controls: null,
    raycaster: new Raycaster(),
  }),
}));

const measure = createMeasureStore();

function MeasuredSpan() {
  return (
    <MeasureTool
      measure={useMeasureControl(measure)}
      modelRef={{ current: null }}
      highlight="#3b82f6"
    />
  );
}

describe('SceneText', () => {
  beforeEach(() => {
    resetAllStores();
    measure.actions.clear();
  });

  it('keeps the page and the ticks while the axis numbers wait for the font', () => {
    const container = expectPageStaysWhileFontLoads(<BinAxisLabels width={2} depth={1.5} />);
    expect(container.querySelector('lineSegments')).toBeVisible();
  });

  it('keeps the page and the lines while a size waits for the font', () => {
    const container = expectPageStaysWhileFontLoads(
      <DimensionLine
        start={[0, 0, 0]}
        end={[10, 0, 0]}
        endCaps={[
          [
            [0, -1, 0],
            [0, 1, 0],
          ],
          [
            [10, -1, 0],
            [10, 1, 0],
          ],
        ]}
        labelPos={[5, -2, 0]}
        label="10 mm"
        anchorX="center"
        anchorY="top"
        color="#abc"
        fontSize={1}
        lineOpacity={0.5}
        textOpacity={0.7}
      />
    );
    expect(container.querySelectorAll('[data-testid="line"]')).toHaveLength(3);
  });

  it('keeps the page while the name on the floor waits for the font', () => {
    expectPageStaysWhileFontLoads(<BinNameLabel width={2} depth={2} name="Bits" />);
  });

  it('keeps the page while a measured distance waits for the font', () => {
    measure.actions.setPoints([
      { x: 0, y: 0, z: 0, kind: 'surface' },
      { x: 12, y: 0, z: 0, kind: 'surface' },
    ]);
    expectPageStaysWhileFontLoads(<MeasuredSpan />);
  });
});
