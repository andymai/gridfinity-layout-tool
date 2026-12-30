import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { mm } from '@/core/types';
import type { StackPrintParams } from '@/core/types';
import { resetAllStores } from '@/test/testUtils';
import { useLayoutStore } from '@/core/store/layout';
import { DEFAULT_BASEPLATE_PARAMS } from '@/core/baseplateDefaults';
import type { StoredBaseplateParams } from '@/core/types';
import { useBaseplatePageStore } from '../../store/baseplatePageStore';
import type { BaseplatePiece } from '../../types/tiling';
import { StackPrintSection } from './StackPrintSection';

const enabled: StackPrintParams = { enabled: true, gapMm: mm(0.2) };

function piece(label: string, col: number, edges: BaseplatePiece['edges']): BaseplatePiece {
  return {
    label,
    col,
    row: 0,
    widthUnits: 5,
    depthUnits: 4,
    gridOffsetX: col * 5,
    gridOffsetY: 0,
    paddingLeft: 0,
    paddingRight: 0,
    paddingFront: 0,
    paddingBack: 0,
    fractionalEdgeX: 'none',
    fractionalEdgeY: 'none',
    edges,
    placementRotationDeg: 0,
  };
}

function splitStackedPlate(connector: Partial<StoredBaseplateParams>): void {
  useBaseplatePageStore.getState().setTiling({
    isSplit: true,
    cols: 2,
    rows: 1,
    pieces: [
      piece('A1', 0, { left: 'exterior', right: 'join', front: 'exterior', back: 'exterior' }),
      piece('B1', 1, { left: 'join', right: 'exterior', front: 'exterior', back: 'exterior' }),
    ],
    margins: [],
    colSizes: [5, 5],
    rowSizes: [4],
    totalWidthUnits: 10,
    totalDepthUnits: 4,
    stackCount: 1,
    stackSeparatorThickness: 0,
    bedLoads: 1,
    paddingReductionHint: null,
    isCustomSplit: false,
    bedOverages: [],
  });
  useLayoutStore.getState().setBaseplateParams({
    ...DEFAULT_BASEPLATE_PARAMS,
    ...connector,
    stackPrint: enabled,
  });
}

const snapClipStripped = /Snap clips can.t be vertically stacked/i;

describe('StackPrintSection', () => {
  afterEach(() => {
    resetAllStores();
    useBaseplatePageStore.getState().setTiling(null);
    useBaseplatePageStore
      .getState()
      .setExportFileNameConfig({ style: 'descriptive', customName: '', format: 'stl' });
  });

  it('renders the toggle without an experimental badge', () => {
    render(<StackPrintSection stackPrint={undefined} onChange={vi.fn()} />);
    expect(screen.getByRole('switch', { name: /vertical stack/i })).toBeInTheDocument();
    expect(screen.queryByText(/Experimental/i)).not.toBeInTheDocument();
  });

  it('enables stacking with air-gap defaults when toggled on', () => {
    const onChange = vi.fn();
    render(<StackPrintSection stackPrint={undefined} onChange={onChange} />);
    fireEvent.click(screen.getByRole('switch', { name: /vertical stack/i }));
    expect(onChange).toHaveBeenCalledWith(expect.objectContaining({ enabled: true }));
  });

  it('disables stacking (onChange undefined) when toggled off', () => {
    const onChange = vi.fn();
    render(<StackPrintSection stackPrint={enabled} onChange={onChange} />);
    fireEvent.click(screen.getByRole('switch', { name: /vertical stack/i }));
    expect(onChange).toHaveBeenCalledWith(undefined);
  });

  it('plays the stack clip from the toggle row', async () => {
    render(<StackPrintSection stackPrint={undefined} onChange={vi.fn()} />);
    await userEvent.click(screen.getByRole('button', { name: 'Watch a clip: Vertical stack' }));
    expect(document.querySelector('video')?.getAttribute('src')).toContain('stackPrint.');
    expect(screen.getByText(/as a vertical stack with gaps between them/)).toBeInTheDocument();
  });

  it('keeps the separation tips behind their info dot', () => {
    render(<StackPrintSection stackPrint={enabled} onChange={vi.fn()} />);
    expect(screen.queryByText(/Multi-material/i)).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /About Tips for separating/i }));
    expect(screen.getByText(/Multi-material/i)).toBeInTheDocument();
  });

  it('warns when there is nothing to stack (default state has no split, single plate)', () => {
    // With no split tiling in the store and copies=1, the drawer is a single
    // plate → stacking has nothing to combine, so the panel surfaces the warning.
    render(<StackPrintSection stackPrint={enabled} onChange={vi.fn()} />);
    expect(screen.getByText(/nothing to stack/i)).toBeInTheDocument();
  });

  it('names the setting that stacks a split whose plates all differ', () => {
    splitStackedPlate({});
    const { unmount } = render(<StackPrintSection stackPrint={enabled} onChange={vi.fn()} />);
    expect(screen.getByText(/Turn on Stack plates of different sizes/)).toBeInTheDocument();
    expect(screen.queryByText(/is one plate/)).not.toBeInTheDocument();
    unmount();

    const mixed = { ...enabled, mixedSizes: true };
    useLayoutStore
      .getState()
      .setBaseplateParams({ ...DEFAULT_BASEPLATE_PARAMS, stackPrint: mixed });
    render(<StackPrintSection stackPrint={mixed} onChange={vi.fn()} />);
    expect(screen.getByText('2 plates stacked into 1 print file.')).toBeInTheDocument();
  });

  it('shows no warning when stacking is disabled', () => {
    render(<StackPrintSection stackPrint={undefined} onChange={vi.fn()} />);
    expect(screen.queryByText(/nothing to stack/i)).not.toBeInTheDocument();
  });

  it('renders the copies stepper when enabled', () => {
    render(<StackPrintSection stackPrint={enabled} onChange={vi.fn()} />);
    expect(screen.getByLabelText('Increase Complete sets')).toBeInTheDocument();
  });

  it('opts in to mixed tile sizes without changing the existing stack defaults', () => {
    const onChange = vi.fn();
    render(<StackPrintSection stackPrint={enabled} onChange={onChange} />);
    fireEvent.click(screen.getByRole('switch', { name: /stack plates of different sizes/i }));
    expect(onChange).toHaveBeenCalledWith(
      expect.objectContaining({ enabled: true, mixedSizes: true, gapMm: mm(0.2) })
    );
  });

  it('increments the copy count through onChange', () => {
    const onChange = vi.fn();
    render(<StackPrintSection stackPrint={{ ...enabled, copies: 2 }} onChange={onChange} />);
    fireEvent.click(screen.getByLabelText('Increase Complete sets'));
    expect(onChange).toHaveBeenCalledWith(expect.objectContaining({ enabled: true, copies: 3 }));
  });

  it('shows the output summary instead of the warning once copies stack a single plate', () => {
    // The summary reads the plan from the layout store, so set copies there too.
    useLayoutStore.getState().setBaseplateParams({
      ...DEFAULT_BASEPLATE_PARAMS,
      stackPrint: { enabled: true, gapMm: mm(0.2), copies: 3 },
    });
    render(<StackPrintSection stackPrint={{ ...enabled, copies: 3 }} onChange={vi.fn()} />);
    expect(screen.queryByText(/nothing to stack/i)).not.toBeInTheDocument();
    expect(screen.getByText(/3 plates stacked into 1 print file/i)).toBeInTheDocument();
  });

  it('shows a warning when vertical stack replaces snap clip', () => {
    splitStackedPlate({ connectorNubs: true, connectorStyle: 'snapClip' });
    render(<StackPrintSection stackPrint={enabled} onChange={vi.fn()} />);
    expect(screen.getByText(snapClipStripped)).toBeInTheDocument();
  });

  it('warns on a plate in one piece only while its outer edges take slots', () => {
    const clips = { connectorNubs: true, connectorStyle: 'snapClip' } as const;
    splitStackedPlate({ ...clips, connectorSlotsAllEdges: true });
    const { tiling, setTiling } = useBaseplatePageStore.getState();
    setTiling(tiling && { ...tiling, isSplit: false });
    const { rerender } = render(<StackPrintSection stackPrint={enabled} onChange={vi.fn()} />);
    expect(screen.getByText(snapClipStripped)).toBeInTheDocument();
    useLayoutStore
      .getState()
      .setBaseplateParams({ ...DEFAULT_BASEPLATE_PARAMS, ...clips, stackPrint: enabled });
    rerender(<StackPrintSection stackPrint={enabled} onChange={vi.fn()} />);
    expect(screen.queryByText(snapClipStripped)).not.toBeInTheDocument();
  });

  it('does not warn when vertical stack is enabled without snap clip', () => {
    splitStackedPlate({ connectorNubs: true, connectorStyle: 'puzzle' });
    render(<StackPrintSection stackPrint={enabled} onChange={vi.fn()} />);
    expect(screen.queryByText(snapClipStripped)).not.toBeInTheDocument();
  });

  it('does not warn when the connector is none', () => {
    splitStackedPlate({ connectorNubs: false, connectorStyle: undefined });
    render(<StackPrintSection stackPrint={enabled} onChange={vi.fn()} />);
    expect(screen.queryByText(snapClipStripped)).not.toBeInTheDocument();
  });

  it('does not warn on a plate with no seams', () => {
    splitStackedPlate({ connectorNubs: true, connectorStyle: 'snapClip' });
    useBaseplatePageStore.getState().setTiling(null);
    render(<StackPrintSection stackPrint={enabled} onChange={vi.fn()} />);
    expect(screen.queryByText(snapClipStripped)).not.toBeInTheDocument();
  });

  it('does not warn for a STEP export, which keeps the clips', () => {
    splitStackedPlate({ connectorNubs: true, connectorStyle: 'snapClip' });
    useBaseplatePageStore
      .getState()
      .setExportFileNameConfig({ style: 'descriptive', customName: '', format: 'step' });
    render(<StackPrintSection stackPrint={enabled} onChange={vi.fn()} />);
    expect(screen.queryByText(snapClipStripped)).not.toBeInTheDocument();
  });

  it('drops the warning when stacking is turned off, and the snap clip comes back', () => {
    splitStackedPlate({ connectorNubs: true, connectorStyle: 'snapClip' });
    const { rerender } = render(<StackPrintSection stackPrint={enabled} onChange={vi.fn()} />);
    expect(screen.getByText(snapClipStripped)).toBeInTheDocument();
    useLayoutStore.getState().setBaseplateParams({
      ...DEFAULT_BASEPLATE_PARAMS,
      connectorNubs: true,
      connectorStyle: 'snapClip',
    });
    rerender(<StackPrintSection stackPrint={undefined} onChange={vi.fn()} />);
    expect(screen.queryByText(snapClipStripped)).not.toBeInTheDocument();
  });
});
