import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, act } from '@testing-library/react';
import { LayerPanel } from '@/features/layers/components/LayerPanel';
import { useLayoutStore } from '@/core/store';
import { useSelectionStore } from '@/core/store/selection';
import { createTestBin, resetAllStores } from '@/test/testUtils';
import { binId, gridUnits, heightUnits, layerId as toLayerId } from '@/core/types';
import type { Layer } from '@/core/types';
import type { DrawerCeilingFit } from '@/shared/utils/drawerCeiling';
import { useSettingsStore } from '@/core/store/settings';

const ceilingState = vi.hoisted(() => ({ fit: null as DrawerCeilingFit | null }));
vi.mock('@/shared/hooks/useDrawerCeiling', () => ({
  useDrawerCeiling: () => ceilingState.fit,
}));

// Capture props passed to the rows for testing callback wiring
let capturedProps: Record<string, unknown> = {};
vi.mock('./LayerRows', () => ({
  LayerRows: (props: Record<string, unknown>) => {
    capturedProps = props;
    return <div data-testid="layer-rows" />;
  },
}));

vi.mock('@/shared/components/ConfirmDialog', () => ({
  ConfirmDialog: ({
    isOpen,
    onConfirm,
    onCancel,
    message,
    title,
  }: {
    isOpen: boolean;
    onConfirm: () => void;
    onCancel: () => void;
    message: string;
    title: string;
  }) =>
    isOpen ? (
      <div data-testid="confirm-dialog">
        <span data-testid="dialog-title">{title}</span>
        <span data-testid="confirm-message">{message}</span>
        <button data-testid="confirm-button" onClick={onConfirm}>
          Confirm
        </button>
        <button data-testid="cancel-button" onClick={onCancel}>
          Cancel
        </button>
      </div>
    ) : null,
}));

function placeBin(onLayer?: Layer['id'], width = 1, depth = 1): void {
  const layout = useLayoutStore.getState().layout;
  useLayoutStore.setState({
    layout: {
      ...layout,
      bins: [
        ...layout.bins,
        createTestBin({
          id: binId(`placed-${String(layout.bins.length)}`),
          layerId: onLayer ?? layout.layers[0].id,
          category: layout.categories[0].id,
          width: gridUnits(width),
          depth: gridUnits(depth),
        }),
      ],
    },
  });
}

describe('LayerPanel', () => {
  beforeEach(() => {
    resetAllStores();
    ceilingState.fit = null;
    capturedProps = {};
    vi.clearAllMocks();
    // Set activeLayerId to match the default layer
    const defaultLayerId = useLayoutStore.getState().layout.layers[0]?.id;
    if (defaultLayerId) {
      useSelectionStore.setState({ activeLayerId: defaultLayerId });
    }
  });

  describe('rendering', () => {
    it('renders Layers title', () => {
      render(<LayerPanel />);

      expect(screen.getByText('Layers')).toBeInTheDocument();
    });

    it('renders add layer button', () => {
      render(<LayerPanel />);

      expect(screen.getByLabelText('Add new layer')).toBeInTheDocument();
    });

    it('renders layer rows as the primary layer UI', () => {
      render(<LayerPanel />);

      expect(screen.getAllByRole('region')).toHaveLength(1);
      expect(screen.getByTestId('layer-rows')).toBeInTheDocument();
    });

    it('passes editingLayerId to the rows', () => {
      render(<LayerPanel />);

      expect(capturedProps.editingLayerId).toBeNull();
    });

    it('shows coverage stats and the tallest stack in a readable tone', () => {
      placeBin();
      const { container } = render(<LayerPanel />);

      expect(screen.getByText(/% filled/)).toBeInTheDocument();
      expect(screen.getByText('Tallest stack')).toBeInTheDocument();
      const faint = Array.from(container.querySelectorAll('.text-content-disabled'));
      expect(faint.filter((element) => element.closest(':disabled') === null)).toEqual([]);
    });

    it('shows no stack meter and no fill line until a bin is placed', () => {
      render(<LayerPanel />);

      expect(screen.queryByText('Tallest stack')).not.toBeInTheDocument();
      expect(screen.queryByText(/% filled/)).not.toBeInTheDocument();
      expect(screen.queryByRole('progressbar')).not.toBeInTheDocument();
    });

    it('gives the fill of the one layer without its bin count, which the row shows', () => {
      placeBin();
      render(<LayerPanel />);

      expect(screen.getByText(/^\d+% filled$/)).toBeInTheDocument();
      expect(screen.getAllByRole('progressbar')).toHaveLength(1);
    });

    it('shows the tallest stack against the drawer, not the sum of layer heights', () => {
      const layout = useLayoutStore.getState().layout;
      const l1 = layout.layers[0].id;
      const l2 = toLayerId('layer-2');
      useLayoutStore.setState({
        layout: {
          ...layout,
          layers: [...layout.layers, { id: l2, name: 'Layer 2', height: heightUnits(9) }],
          bins: [
            createTestBin({ id: binId('low'), layerId: l1, height: heightUnits(3) }),
            createTestBin({ id: binId('high'), layerId: l2, height: heightUnits(2) }),
          ],
        },
      });

      render(<LayerPanel />);

      expect(screen.getByText('Tallest stack')).toBeInTheDocument();
      expect(screen.getByText(`5/${String(layout.drawer.height)}u`)).toBeInTheDocument();
      expect(screen.queryByText(/taller than the drawer/)).not.toBeInTheDocument();
    });

    it('warns when the tallest stack passes the drawer', () => {
      const layout = useLayoutStore.getState().layout;
      useLayoutStore.setState({
        layout: {
          ...layout,
          drawer: { ...layout.drawer, height: heightUnits(4) },
          bins: [createTestBin({ layerId: layout.layers[0].id, height: heightUnits(6) })],
        },
      });

      render(<LayerPanel />);

      expect(screen.getByText('2u taller than the drawer')).toBeInTheDocument();
    });

    it('returns null when no active layer', () => {
      const layout = useLayoutStore.getState().layout;
      useLayoutStore.setState({
        layout: { ...layout, layers: [] },
      });
      useSelectionStore.setState({ activeLayerId: toLayerId('') });

      const { container } = render(<LayerPanel />);

      expect(container.firstChild).toBeNull();
    });
  });

  describe('drawer ceiling', () => {
    it('names the overflow in the measure unit', () => {
      useSettingsStore.getState().updateSetting('measureUnit', 'in');
      ceilingState.fit = {
        ceilingMm: 50,
        tallestMm: 56.35,
        slackMm: -6.35,
        fits: false,
        overflowing: [],
      };
      render(<LayerPanel />);
      expect(
        screen.getByText('Stack stands 0.25 in above your measured drawer')
      ).toBeInTheDocument();
    });
  });

  describe('adding layers', () => {
    it('adds a new layer when add button clicked', () => {
      render(<LayerPanel />);

      fireEvent.click(screen.getByLabelText('Add new layer'));

      const layers = useLayoutStore.getState().layout.layers;
      expect(layers).toHaveLength(2);
    });

    it('disables add button when max layers reached', () => {
      const layout = useLayoutStore.getState().layout;
      const layers: Layer[] = [];
      for (let i = 0; i < 10; i++) {
        layers.push({
          id: toLayerId(`layer-${i}`),
          name: `Layer ${i + 1}`,
          height: heightUnits(1),
        });
      }
      useLayoutStore.setState({
        layout: { ...layout, layers },
      });
      useSelectionStore.setState({ activeLayerId: toLayerId('layer-0') });

      render(<LayerPanel />);

      expect(screen.getByLabelText('Add new layer')).toBeDisabled();
    });

    it('keeps add enabled when layer heights already fill the drawer', () => {
      const layout = useLayoutStore.getState().layout;
      useLayoutStore.setState({
        layout: {
          ...layout,
          drawer: { ...layout.drawer, height: heightUnits(3) },
          layers: [{ id: toLayerId('layer-1'), name: 'Layer 1', height: heightUnits(3) }],
        },
      });
      useSelectionStore.setState({ activeLayerId: toLayerId('layer-1') });

      render(<LayerPanel />);

      expect(screen.getByLabelText('Add new layer')).toBeEnabled();
    });

    it('sets new layer as active', () => {
      render(<LayerPanel />);

      const initialActiveId = useSelectionStore.getState().activeLayerId;
      fireEvent.click(screen.getByLabelText('Add new layer'));

      expect(useSelectionStore.getState().activeLayerId).not.toBe(initialActiveId);
    });
  });

  describe('deleting layers', () => {
    beforeEach(() => {
      const layout = useLayoutStore.getState().layout;
      useLayoutStore.setState({
        layout: {
          ...layout,
          layers: [
            { id: toLayerId('layer-1'), name: 'Layer 1', height: heightUnits(3) },
            { id: toLayerId('layer-2'), name: 'Layer 2', height: heightUnits(3) },
          ],
        },
      });
      useSelectionStore.setState({ activeLayerId: toLayerId('layer-2') });
    });

    it('shows confirm dialog when onDeleteLayer callback is triggered', () => {
      render(<LayerPanel />);

      act(() => {
        (capturedProps.onDeleteLayer as (id: string) => void)('layer-2');
      });

      expect(screen.getByTestId('confirm-dialog')).toBeInTheDocument();
    });

    it('shows layer name in confirm dialog', () => {
      render(<LayerPanel />);

      act(() => {
        (capturedProps.onDeleteLayer as (id: string) => void)('layer-2');
      });

      expect(screen.getByTestId('confirm-message')).toHaveTextContent('Layer 2');
    });

    it('deletes layer when confirmed', () => {
      render(<LayerPanel />);

      act(() => {
        (capturedProps.onDeleteLayer as (id: string) => void)('layer-2');
      });
      fireEvent.click(screen.getByTestId('confirm-button'));

      const layers = useLayoutStore.getState().layout.layers;
      expect(layers).toHaveLength(1);
      expect(layers[0].id).toBe('layer-1');
    });

    it('closes dialog when cancelled', () => {
      render(<LayerPanel />);

      act(() => {
        (capturedProps.onDeleteLayer as (id: string) => void)('layer-2');
      });
      fireEvent.click(screen.getByTestId('cancel-button'));

      expect(screen.queryByTestId('confirm-dialog')).not.toBeInTheDocument();
    });

    it('switches to remaining layer after delete', () => {
      render(<LayerPanel />);

      act(() => {
        (capturedProps.onDeleteLayer as (id: string) => void)('layer-2');
      });
      fireEvent.click(screen.getByTestId('confirm-button'));

      expect(useSelectionStore.getState().activeLayerId).toBe('layer-1');
    });
  });

  describe('diagram callback wiring', () => {
    it('wires onNameChange to update layer name in store', () => {
      render(<LayerPanel />);

      const layerId = useLayoutStore.getState().layout.layers[0].id;
      act(() => {
        (capturedProps.onNameChange as (id: string, name: string) => void)(layerId, 'New Name');
      });

      expect(useLayoutStore.getState().layout.layers[0].name).toBe('New Name');
    });

    it('wires onHeightChange to update layer height in store', () => {
      render(<LayerPanel />);

      const layerId = useLayoutStore.getState().layout.layers[0].id;
      const initialHeight = useLayoutStore.getState().layout.layers[0].height;
      act(() => {
        (capturedProps.onHeightChange as (id: string, delta: number) => void)(layerId, 1);
      });

      expect(useLayoutStore.getState().layout.layers[0].height).toBe(initialHeight + 1);
    });

    it('wires onEditingStart to set activeLayer and editingLayerId', () => {
      const layout = useLayoutStore.getState().layout;
      useLayoutStore.setState({
        layout: {
          ...layout,
          layers: [
            { id: toLayerId('layer-1'), name: 'Layer 1', height: heightUnits(3) },
            { id: toLayerId('layer-2'), name: 'Layer 2', height: heightUnits(3) },
          ],
        },
      });
      useSelectionStore.setState({ activeLayerId: toLayerId('layer-1') });

      render(<LayerPanel />);

      act(() => {
        (capturedProps.onEditingStart as (id: string) => void)('layer-2');
      });

      expect(useSelectionStore.getState().activeLayerId).toBe('layer-2');
    });

    it('wires onEditingEnd to clear editingLayerId', () => {
      render(<LayerPanel />);

      // Start editing
      const layerId = useLayoutStore.getState().layout.layers[0].id;
      act(() => {
        (capturedProps.onEditingStart as (id: string) => void)(layerId);
      });

      // End editing
      act(() => {
        (capturedProps.onEditingEnd as () => void)();
      });

      expect(capturedProps.editingLayerId).toBeNull();
    });
  });

  describe('multiple layers', () => {
    beforeEach(() => {
      const layout = useLayoutStore.getState().layout;
      useLayoutStore.setState({
        layout: {
          ...layout,
          layers: [
            { id: toLayerId('layer-1'), name: 'Layer 1', height: heightUnits(3) },
            { id: toLayerId('layer-2'), name: 'Layer 2', height: heightUnits(3) },
          ],
        },
      });
      useSelectionStore.setState({ activeLayerId: toLayerId('layer-1') });
    });

    it('names the active layer in the fill line, which the Fill button acts on', () => {
      // 5×4 of the 10×8 cells: a share of both layers would read 13%.
      placeBin(toLayerId('layer-1'), 5, 4);
      render(<LayerPanel />);

      expect(screen.getByText('Layer 1: 25% filled')).toBeInTheDocument();
    });

    it('gives an empty active layer 0%, not a share of all the layers', () => {
      placeBin(toLayerId('layer-1'));
      useSelectionStore.setState({ activeLayerId: toLayerId('layer-2') });
      render(<LayerPanel />);

      expect(screen.getByText('Layer 2: 0% filled')).toBeInTheDocument();
    });
  });

  describe('coverage calculations', () => {
    it('calculates coverage based on bin area', () => {
      const layout = useLayoutStore.getState().layout;
      const layerId = layout.layers[0].id;

      useLayoutStore.setState({
        layout: {
          ...layout,
          bins: [
            createTestBin({
              id: binId('bin-1'),
              width: gridUnits(5),
              depth: gridUnits(4),
              layerId,
              category: layout.categories[0].id,
            }),
          ],
        },
      });

      render(<LayerPanel />);

      // 5×4 = 20 cells out of 10×8 = 80 cells = 25%
      expect(screen.getByText(/25% filled/)).toBeInTheDocument();
    });

    it('counts only the cells of a custom shape', () => {
      const layout = useLayoutStore.getState().layout;
      const layerId = layout.layers[0].id;
      // A 4x4 bin with its back-right 2x2 unit empty: 12 cells of the 80.
      const cells: (0 | 1)[] = [];
      for (let r = 0; r < 8; r++) for (let c = 0; c < 8; c++) cells.push(r >= 4 && c >= 4 ? 0 : 1);

      useLayoutStore.setState({
        layout: {
          ...layout,
          bins: [
            createTestBin({
              id: binId('bin-1'),
              width: gridUnits(4),
              depth: gridUnits(4),
              layerId,
              category: layout.categories[0].id,
              cellMask: { cols: 8, rows: 8, cells },
            }),
          ],
        },
      });

      render(<LayerPanel />);

      expect(screen.getByText(/15% filled/)).toBeInTheDocument();
    });
  });
});
