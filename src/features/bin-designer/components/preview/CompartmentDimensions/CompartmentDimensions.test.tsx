import type { ReactNode } from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import { resetAllStores } from '@/test/testUtils';
import { useDesignerStore } from '@/features/bin-designer/store';
import { DEFAULT_BIN_PARAMS, DEFAULT_UI_STATE } from '@/features/bin-designer/constants';
import { createUniformGrid } from '@/features/bin-designer/utils/compartments';
import { binDimensions, cutoutInterior } from '@/features/bin-designer/utils/binDimensions';
import {
  compartmentCavityExact,
  formatCompactMm,
} from '@/features/bin-designer/utils/compartmentDimensions';
import type { DividerOverride } from '@/features/bin-designer/types';
import { CompartmentDimensions } from './CompartmentDimensions';

vi.mock('@react-three/fiber', () => ({
  Canvas: ({ children }: { children: ReactNode }) => <div data-testid="r3f-canvas">{children}</div>,
  useFrame: vi.fn(),
  extend: vi.fn(),
}));

vi.mock('@react-three/drei', () => ({
  Line: () => <div data-testid="line" />,
  Text: ({
    children,
    position,
    anchorX,
  }: {
    children: ReactNode;
    position: [number, number, number];
    anchorX: string;
  }) => (
    <div
      data-testid="r3f-text"
      data-x={position[0]}
      data-y={position[1]}
      data-z={position[2]}
      data-anchor={anchorX}
    >
      {children}
    </div>
  ),
}));

vi.mock('@/shared/hooks/useThemeEffect', () => ({
  useThreeColors: () => ({ lineColor: '#888888', gradientBottom: '#111111' }),
}));

function setStore(
  hoveredCompartmentId: number | null,
  cols: number,
  rows: number,
  dividerOverrides?: DividerOverride[]
): void {
  useDesignerStore.setState({
    params: {
      ...DEFAULT_BIN_PARAMS,
      compartments: { ...createUniformGrid(cols, rows, 1.2), dividerOverrides },
    },
    ui: { ...DEFAULT_UI_STATE, hoveredCompartmentId },
  });
}

describe('CompartmentDimensions', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetAllStores();
  });

  it('renders nothing when no compartment is hovered', () => {
    setStore(null, 2, 2);
    const { container } = render(<CompartmentDimensions />);
    expect(container.firstChild).toBeNull();
  });

  it('renders nothing for a single-compartment (1×1) grid', () => {
    setStore(0, 1, 1);
    const { container } = render(<CompartmentDimensions />);
    expect(container.firstChild).toBeNull();
  });

  it('draws width, depth, and height lines for the hovered compartment', () => {
    setStore(0, 2, 2);
    render(<CompartmentDimensions />);
    // 3 main lines + 6 end caps
    expect(screen.getAllByTestId('line').length).toBe(9);
    // width, depth, height labels
    expect(screen.getAllByTestId('r3f-text').length).toBe(3);
  });

  it('shows the pinned compartment over the one under the pointer', () => {
    setStore(0, 2, 2);
    useDesignerStore.setState((st) => ({
      ui: {
        ...st.ui,
        pinnedCompartmentId: 3,
        pinnedCompartmentCells: st.params.compartments.cells,
      },
    }));
    render(<CompartmentDimensions />);
    const { params } = useDesignerStore.getState();
    const { innerW, innerD } = binDimensions(params);
    const pinned = compartmentCavityExact(params.compartments, 3, innerW, innerD);
    const labels = screen.getAllByTestId('r3f-text');
    expect(labels).toHaveLength(3);
    expect(Number(labels[0].getAttribute('data-x'))).toBeCloseTo(
      ((pinned?.xMin ?? 0) + (pinned?.xMax ?? 0)) / 2
    );
  });

  it('lies over the interior as built, which an overhang on one side widens and moves', () => {
    setStore(0, 2, 2);
    useDesignerStore.setState((st) => ({
      params: { ...st.params, overhang: { ...st.params.overhang, right: 10 } },
    }));
    const { container } = render(<CompartmentDimensions />);
    const { params } = useDesignerStore.getState();
    const interior = cutoutInterior(params);
    expect(interior.offsetX).not.toBe(0);
    expect(container.querySelector('group')?.getAttribute('position')).toBe(
      `${interior.offsetX},${interior.offsetY},0`
    );
    const exact = compartmentCavityExact(params.compartments, 0, interior.innerW, interior.innerD);
    expect(screen.getAllByTestId('r3f-text')[0].textContent).toBe(
      `${formatCompactMm(exact?.width ?? 0)} mm`
    );
  });

  it('shows every compartment while Show all sizes is on, each with its width and depth', () => {
    setStore(null, 3, 2);
    useDesignerStore.setState((st) => ({ ui: { ...st.ui, showAllCompartmentSizes: true } }));
    render(<CompartmentDimensions />);
    // The shared divider height would only crowd the compartment in front.
    expect(screen.getAllByTestId('r3f-text')).toHaveLength(6 * 2);
    expect(screen.getAllByTestId('line')).toHaveLength(6 * 6);
    const { params } = useDesignerStore.getState();
    const { innerW, innerD } = binDimensions(params);
    const expected = [0, 1, 2, 3, 4, 5].flatMap((id) => {
      const c = compartmentCavityExact(params.compartments, id, innerW, innerD);
      return [`${formatCompactMm(c?.width ?? 0)} mm`, `${formatCompactMm(c?.depth ?? 0)} mm`];
    });
    expect(screen.getAllByTestId('r3f-text').map((t) => t.textContent)).toEqual(expected);
  });

  it('follows a divider moved with Shift, as the 2D readout does', () => {
    const width = () => screen.getAllByTestId('r3f-text')[0].textContent;
    setStore(0, 2, 2);
    const { rerender } = render(<CompartmentDimensions />);
    const straight = width();

    setStore(0, 2, 2, [{ compartmentA: 0, compartmentB: 1, offsetStart: 5, offsetEnd: 5 }]);
    rerender(<CompartmentDimensions />);

    const { params } = useDesignerStore.getState();
    const { innerW, innerD } = binDimensions(params);
    const exact = compartmentCavityExact(params.compartments, 0, innerW, innerD);
    expect(width()).not.toBe(straight);
    expect(width()).toBe(`${formatCompactMm(exact?.width ?? 0)} mm`);
  });

  const labels = () =>
    screen.getAllByTestId('r3f-text').map((el) => ({
      x: Number(el.dataset.x),
      y: Number(el.dataset.y),
      z: Number(el.dataset.z),
      anchor: el.dataset.anchor,
    }));

  it('keeps the three labels apart in a compartment seen from above', () => {
    // 3×3 cells in a 2×2 bin: about 26 mm a side.
    setStore(0, 3, 3);
    render(<CompartmentDimensions />);
    const [width, depth, height] = labels();
    // A row behind the width label, and to the right of the depth label's column.
    expect(height.y).toBeGreaterThan(width.y + 3.5);
    expect(height.anchor).toBe('left');
    expect(height.x).toBeGreaterThanOrEqual(depth.x + 3.5);
  });

  // In one plane the rows keep their gap from any view; a label lower down
  // slides onto the width label as the camera tips toward the front.
  it.each([
    ['a wide', 3],
    ['a narrow', 6],
  ])('lays all three labels of %s compartment in one plane', (_, cells) => {
    setStore(0, cells, cells);
    render(<CompartmentDimensions />);
    const [width, depth, height] = labels();
    expect(depth.z).toBe(width.z);
    expect(height.z).toBe(width.z);
  });

  it('moves the height label in front of a cavity too narrow to hold it', () => {
    // 6×6 cells in a 2×2 bin: about 12 mm a side, too narrow for the row beside the depth label.
    setStore(0, 6, 6);
    render(<CompartmentDimensions />);
    const [width, , height] = labels();
    expect(height.anchor).toBe('center');
    expect(height.x).toBeCloseTo(width.x);
    expect(height.y).toBeLessThan(width.y);
  });

  it('renders nothing when the hovered id is absent from the grid', () => {
    setStore(99, 2, 2);
    const { container } = render(<CompartmentDimensions />);
    expect(container.firstChild).toBeNull();
  });
});
