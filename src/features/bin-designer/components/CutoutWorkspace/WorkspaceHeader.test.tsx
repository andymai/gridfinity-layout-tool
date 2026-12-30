import { describe, it, expect, vi, beforeEach } from 'vitest';
import { act, render, screen, fireEvent, within } from '@testing-library/react';
import { createStore } from 'zustand/vanilla';
import { useCutoutSelection, useDesignerStore } from '@/features/bin-designer/store';
import type { CursorPosition } from './useCutoutWorkspacePointer';
import { WorkspaceHeader } from './WorkspaceHeader';

vi.mock('@/i18n', async () => await import('@/test/mocks/i18nEcho'));

vi.mock('@/features/bin-designer/store', () => ({
  useDesignerStore: vi.fn(),
  // Selector-aware: the header reads the drill-in level for the breadcrumb and
  // for the arrange units, so a bare vi.fn() would hand both a function.
  useCutoutSelection: vi.fn((selector: (state: unknown) => unknown) =>
    selector({ groupContext: [], setGroupContext: vi.fn() })
  ),
}));

vi.mock('../panel/CutoutsSection/geometry', () => ({
  computeBounds: vi.fn(() => ({ minX: 0, minY: 0, maxX: 10, maxY: 10 })),
  getEffectiveBounds: vi.fn((c: { x: number; y: number; width: number; depth: number }) => ({
    minX: c.x,
    minY: c.y,
    maxX: c.x + c.width,
    maxY: c.y + c.depth,
  })),
  distributeHorizontally: vi.fn(() => ({})),
  distributeVertically: vi.fn(() => ({})),
  centerInBin: vi.fn(() => ({})),
}));

vi.mock('../panel/CutoutsSection/autoArrange', () => ({
  autoArrangeCutouts: vi.fn(() => ({})),
}));

const defaultProps = {
  zoomPercent: 100,
  onZoomIn: vi.fn(),
  onZoomOut: vi.fn(),
  onFitToView: vi.fn(),
  cursor: createStore<CursorPosition | null>(() => null),
  cutouts: [],
  selection: new Set<string>(),
  binWidth: 40,
  binDepth: 40,
  onUpdateBatch: vi.fn(),
  onDelete: vi.fn(),
  onDuplicate: vi.fn(),
  onGroup: vi.fn(),
  onUngroup: vi.fn(),
  onSetGroupOp: vi.fn(),
  onReorder: vi.fn(),
  onClearAll: vi.fn(),
};

describe('WorkspaceHeader', () => {
  const member = (id: string, groupId: string | null) => ({
    id,
    shape: 'rectangle' as const,
    x: 0,
    y: 0,
    width: 10,
    depth: 10,
    cutDepth: 5,
    rotation: 0,
    cornerRadius: 0,
    label: '',
    groupId,
    locked: false,
    hidden: false,
  });

  const mockGroupContext = (groupContext: readonly string[]) =>
    vi
      .mocked(useCutoutSelection)
      .mockImplementation(((selector: (state: unknown) => unknown) =>
        selector({ groupContext, setGroupContext: vi.fn() })) as never);

  beforeEach(() => {
    mockGroupContext([]);
    // The header's only other selector reads an action; `cutoutGroupNames` is
    // absent on a design that has never named a group.
    vi.mocked(useDesignerStore).mockImplementation(((selector: (state: unknown) => unknown) =>
      selector({
        setCutoutEditorOpen: vi.fn(),
        params: { cutoutGroupNames: undefined },
      })) as never);
  });

  it('renders the workspace title', () => {
    render(<WorkspaceHeader {...defaultProps} />);
    expect(screen.getByText('binDesigner.cutoutEditor.title')).toBeInTheDocument();
  });

  it('shows the position of the pointer on the board', () => {
    const cursor = createStore<CursorPosition | null>(() => null);
    render(<WorkspaceHeader {...defaultProps} cursor={cursor} />);
    act(() => cursor.setState({ x: 4, y: 5.25 }));
    expect(screen.getByText(/^X: /)).toHaveTextContent('X: 4.0 Y: 5.3');
  });

  it('offers a labeled Scan a tool button when scanning is available', () => {
    const onScanTool = vi.fn();
    const { unmount } = render(<WorkspaceHeader {...defaultProps} onScanTool={onScanTool} />);
    fireEvent.click(screen.getByRole('button', { name: 'binDesigner.cutouts.scanImport.title' }));
    expect(onScanTool).toHaveBeenCalledOnce();
    unmount();

    render(<WorkspaceHeader {...defaultProps} />);
    expect(screen.queryByText('binDesigner.cutouts.scanImport.title')).toBeNull();
  });

  it('displays the zoom percentage', () => {
    render(<WorkspaceHeader {...defaultProps} zoomPercent={125} />);
    expect(screen.getByText('125%')).toBeInTheDocument();
  });

  it('renders zoom control buttons', () => {
    render(<WorkspaceHeader {...defaultProps} />);
    expect(screen.getByTitle('binDesigner.cutoutEditor.zoomIn')).toBeInTheDocument();
    expect(screen.getByTitle('binDesigner.cutoutEditor.zoomOut')).toBeInTheDocument();
  });

  it('renders the done button', () => {
    render(<WorkspaceHeader {...defaultProps} />);
    expect(screen.getByText('binDesigner.cutoutEditor.done')).toBeInTheDocument();
  });

  it('shows clear all when cutouts exist and nothing selected', () => {
    const cutout = {
      id: 'c1',
      shape: 'rectangle' as const,
      x: 0,
      y: 0,
      width: 10,
      depth: 10,
      cutDepth: 5,
      rotation: 0,
      cornerRadius: 0,
      label: '',
      groupId: null,
      locked: false,
      hidden: false,
    };
    render(<WorkspaceHeader {...defaultProps} cutouts={[cutout]} />);
    expect(screen.getByText('binDesigner.cutouts.clearAll')).toBeInTheDocument();
  });

  it('names raised shapes when it asks before clearing the raised board', () => {
    const cutout = {
      id: 'c1',
      shape: 'circle' as const,
      x: 0,
      y: 0,
      width: 10,
      depth: 10,
      cutDepth: 5,
      rotation: 0,
      cornerRadius: 0,
      label: '',
      groupId: null,
    };
    render(<WorkspaceHeader {...defaultProps} cutouts={[cutout]} raised />);
    fireEvent.click(screen.getByText('binDesigner.cutouts.clearAll'));
    expect(screen.getByText('binDesigner.raisedShapes.clearAllTitle')).toBeInTheDocument();
    expect(screen.queryByText('binDesigner.cutouts.clearAllConfirmTitle')).not.toBeInTheDocument();
  });

  it('shows duplicate and delete for single selection', () => {
    const cutout = {
      id: 'c1',
      shape: 'rectangle' as const,
      x: 0,
      y: 0,
      width: 10,
      depth: 10,
      cutDepth: 5,
      rotation: 0,
      cornerRadius: 0,
      label: '',
      groupId: null,
      locked: false,
      hidden: false,
    };
    render(<WorkspaceHeader {...defaultProps} cutouts={[cutout]} selection={new Set(['c1'])} />);
    expect(screen.getByText('common.duplicate')).toBeInTheDocument();
    expect(screen.getByText('common.delete')).toBeInTheDocument();
  });

  it('deletes and duplicates through the actions it is given', () => {
    const onDelete = vi.fn();
    const onDuplicate = vi.fn();
    render(
      <WorkspaceHeader
        {...defaultProps}
        cutouts={[member('c1', null)]}
        selection={new Set(['c1'])}
        onDelete={onDelete}
        onDuplicate={onDuplicate}
      />
    );
    fireEvent.click(screen.getByText('common.duplicate'));
    fireEvent.click(screen.getByText('common.delete'));
    expect(onDuplicate).toHaveBeenCalledOnce();
    expect(onDelete).toHaveBeenCalledOnce();
  });

  it('gives each action an icon for a narrow bar and keeps its name', () => {
    render(
      <WorkspaceHeader
        {...defaultProps}
        cutouts={[member('c1', null), member('c2', null)]}
        selection={new Set(['c1'])}
      />
    );
    for (const name of ['common.duplicate', 'common.delete', 'binDesigner.cutouts.clearAll']) {
      const button = screen.getByRole('button', { name });
      expect(button).toHaveAttribute('aria-label', name);
      expect(button.querySelector('svg')).toBeInTheDocument();
    }
  });

  it('turns Delete off when there is nothing that it may delete', () => {
    render(
      <WorkspaceHeader
        {...defaultProps}
        cutouts={[member('c1', null)]}
        selection={new Set(['c1'])}
        onDelete={undefined}
      />
    );
    expect(screen.getByRole('button', { name: 'common.delete' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'common.duplicate' })).toBeEnabled();
  });

  it('shows alignment buttons for multi-selection', () => {
    const cutouts = [
      {
        id: 'c1',
        shape: 'rectangle' as const,
        x: 0,
        y: 0,
        width: 10,
        depth: 10,
        cutDepth: 5,
        rotation: 0,
        cornerRadius: 0,
        label: '',
        groupId: null,
        locked: false,
        hidden: false,
      },
      {
        id: 'c2',
        shape: 'rectangle' as const,
        x: 15,
        y: 15,
        width: 10,
        depth: 10,
        cutDepth: 5,
        rotation: 0,
        cornerRadius: 0,
        label: '',
        groupId: null,
        locked: false,
        hidden: false,
      },
    ];
    render(
      <WorkspaceHeader {...defaultProps} cutouts={cutouts} selection={new Set(['c1', 'c2'])} />
    );
    expect(screen.getByTitle('binDesigner.cutouts.alignLeft')).toBeInTheDocument();
    expect(screen.getByTitle('binDesigner.cutouts.alignRight')).toBeInTheDocument();
    expect(screen.getByTitle('binDesigner.cutouts.spaceCentersH')).toBeInTheDocument();
    expect(screen.getByTitle('binDesigner.cutouts.spaceCentersV')).toBeInTheDocument();
    // Centering is an icon group now, and all three axes are offered.
    expect(screen.getByTitle('binDesigner.cutouts.centerInBin')).toBeInTheDocument();
    expect(screen.getByTitle('binDesigner.cutouts.centerH')).toBeInTheDocument();
    expect(screen.getByTitle('binDesigner.cutouts.centerV')).toBeInTheDocument();
    expect(screen.getByTitle('binDesigner.cutouts.pathfinder.union')).toBeInTheDocument();
  });

  it('keeps Clear all beside the selected count, out of the selection toolbar', () => {
    const loose = [member('c1', null), member('c2', null)];
    render(<WorkspaceHeader {...defaultProps} cutouts={loose} selection={new Set(['c1', 'c2'])} />);
    const toolbar = screen.getByRole('toolbar', {
      name: 'binDesigner.cutoutEditor.multiSelectToolbar',
    });
    expect(within(toolbar).queryByText('binDesigner.cutouts.clearAll')).toBeNull();
    fireEvent.click(screen.getByText('binDesigner.cutouts.clearAll'));
    expect(screen.getByText('binDesigner.cutouts.clearAllConfirmTitle')).toBeInTheDocument();
  });

  it('offers Group for a loose multi-selection and Ungroup once grouped', () => {
    const loose = [member('c1', null), member('c2', null)];
    const { unmount } = render(
      <WorkspaceHeader {...defaultProps} cutouts={loose} selection={new Set(['c1', 'c2'])} />
    );
    expect(screen.getByText('binDesigner.cutouts.group')).toBeInTheDocument();
    expect(screen.queryByText('binDesigner.cutouts.ungroup')).not.toBeInTheDocument();
    unmount();

    const grouped = [member('c1', 'g1'), member('c2', 'g1')];
    render(
      <WorkspaceHeader {...defaultProps} cutouts={grouped} selection={new Set(['c1', 'c2'])} />
    );
    expect(screen.queryByText('binDesigner.cutouts.group')).not.toBeInTheDocument();
    expect(screen.getByText('binDesigner.cutouts.ungroup')).toBeInTheDocument();
  });

  it.each([
    { name: 'a group of two with one loose shape', groups: ['g1', 'g1', null], enabled: false },
    { name: 'a group of three', groups: ['g1', 'g1', 'g1'], enabled: false },
    { name: 'a group with two loose shapes', groups: ['g1', 'g1', null, null], enabled: true },
    { name: 'three loose shapes', groups: [null, null, null], enabled: true },
    {
      name: 'three shapes of an opened group',
      groups: ['g1', 'g1', 'g1'],
      context: ['g1'],
      enabled: true,
    },
    {
      name: 'two shapes of an opened group',
      groups: ['g1', 'g1'],
      context: ['g1'],
      enabled: false,
    },
    {
      name: 'two of four loose shapes',
      groups: [null, null, null, null],
      selectedCount: 2,
      enabled: false,
    },
  ])(
    'sets the spacing buttons for $name (on: $enabled)',
    ({ groups, context = [], selectedCount = groups.length, enabled }) => {
      mockGroupContext(context);
      const cutouts = groups.map((groupId, i) => member(`c${i}`, groupId));
      render(
        <WorkspaceHeader
          {...defaultProps}
          cutouts={cutouts}
          selection={new Set(cutouts.slice(0, selectedCount).map((c) => c.id))}
        />
      );
      for (const key of ['distributeH', 'distributeV', 'spaceCentersH', 'spaceCentersV']) {
        const button = screen.getByRole('button', { name: `binDesigner.cutouts.${key}` });
        expect(button.hasAttribute('disabled')).toBe(!enabled);
      }
    }
  );
});
