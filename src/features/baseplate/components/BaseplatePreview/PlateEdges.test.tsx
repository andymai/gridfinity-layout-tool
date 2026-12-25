import { renderHook } from '@testing-library/react';
import type { ReactElement } from 'react';
import { BufferGeometry, LineBasicMaterial, PerspectiveCamera, Scene } from 'three';
import type { LineSegments, Vector2, WebGLRenderer } from 'three';
import { beforeEach, describe, expect, it } from 'vitest';
import { useSettingsStore } from '@/core/store/settings';
import { resetAllStores } from '@/test/testUtils';
import { PlateEdges } from './PlateEdges';

const LIGHT_PLATE = '#d4d8dc';
const BLACK_PLATE = '#1f2937';
const BLUE_PLATE = '#3b82f6';

const NEAR = 200;
const FAR = 1200;

interface Look {
  readonly opacity?: number;
  readonly xray?: boolean;
}

/** The edges' material as drawn from `distance` mm, on a view 800 pixels high. */
function drawn(modelColor: string, distance: number, { opacity, xray = false }: Look = {}) {
  const geometry = new BufferGeometry();
  const { result } = renderHook(() => PlateEdges({ geometry, modelColor, xray, opacity }));
  const { onBeforeRender, children } = (
    result.current as ReactElement<
      Pick<LineSegments, 'onBeforeRender'> & {
        children: ReactElement<{ color: string; transparent: boolean }>;
      }
    >
  ).props;
  const material = new LineBasicMaterial(children.props);
  const camera = new PerspectiveCamera(45, 1, 0.1, 10_000);
  camera.position.set(0, 0, distance);
  camera.updateMatrixWorld();
  const renderer = { getDrawingBufferSize: (size: Vector2) => size.set(600, 800) };
  onBeforeRender(
    renderer as unknown as WebGLRenderer,
    new Scene(),
    camera,
    geometry,
    material,
    null as never
  );
  return material;
}

const setTheme = (theme: 'dark' | 'light') =>
  useSettingsStore.getState().updateSetting('theme', theme);

describe('PlateEdges', () => {
  beforeEach(() => {
    resetAllStores();
    setTheme('dark');
  });

  it('fades black edges on a small plate in dark mode', () => {
    expect(drawn(LIGHT_PLATE, NEAR).opacity).toBe(1);
    const small = drawn(LIGHT_PLATE, FAR);
    expect(small.color.getHexString()).toBe('000000');
    expect(small.opacity).toBeLessThan(0.3);
  });

  it('starts transparent, or three.js would ignore the opacity', () => {
    expect(drawn(LIGHT_PLATE, NEAR).transparent).toBe(true);
  });

  it('keeps edges that stand out from the backdrop', () => {
    expect(drawn(BLACK_PLATE, FAR).opacity).toBe(1);
    setTheme('light');
    expect(drawn(LIGHT_PLATE, FAR).opacity).toBe(1);
  });

  it('fades light edges on a small black plate in light mode', () => {
    setTheme('light');
    expect(drawn(BLACK_PLATE, FAR).opacity).toBeLessThan(0.3);
  });

  it('keeps the edges of a plate that hardly shows in X-ray', () => {
    const edges = drawn(BLUE_PLATE, FAR, { xray: true });
    expect(edges.color.getHexString()).not.toBe('000000');
    expect(edges.opacity).toBe(1);
  });

  it('keeps within the opacity that it is given', () => {
    expect(drawn(LIGHT_PLATE, NEAR, { opacity: 0.4 }).opacity).toBeCloseTo(0.4);
  });
});
