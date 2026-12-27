import { describe, it, expect, beforeEach, onTestFinished, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { MultiBinContextMenu } from './MultiBinContextMenu';
import { resetAllStores } from '@/test/testUtils';
import { useLayoutStore } from '@/core/store/layout';
import { STAGING_ID } from '@/core/constants';
import type { BinId, LayerId } from '@/core/types';
import { binId, categoryId, gridUnits, heightUnits, layerId } from '@/core/types';
import { layoutCommands } from '@/test/layoutCommands';

vi.mock('@/shared/components/ContextMenu', () => ({
  ContextMenuContainer: ({ children }: { children: React.ReactNode }) => (
    <div data-testid="context-menu">{children}</div>
  ),
  ContextMenuItem: ({ label, onClick }: { label: string; onClick: () => void }) => (
    <button onClick={onClick}>{label}</button>
  ),
  ContextMenuDivider: () => <div data-testid="divider" />,
}));

vi.mock('@/shared/contexts', () => ({
  useMutations: () => ({
    deleteBins: vi.fn(),
    updateBin: vi.fn(),
    expandBinsToFit: vi.fn(),
  }),
}));

const mergeDialog = vi.hoisted(() => ({ loads: true }));
vi.mock('@/features/design-linking/components/Dialogs/MakeBentoDialog', () => ({
  MakeBentoDialog: ({ onClose }: { onClose: () => void }) => {
    if (!mergeDialog.loads) throw new Error('Failed to fetch dynamically imported module');
    return <button onClick={onClose}>close merge</button>;
  },
}));

vi.mock('@/shared/hooks/useContextMenu', () => ({
  useContextMenu: () => ({ menuRef: { current: null } }),
}));

vi.mock('@/i18n', () => ({
  useTranslation: () => (key: string, params?: Record<string, number | string>) => {
    if (key === 'mobile.multiBinMenu.selectedBins')
      return `${String(params?.count ?? 0)} Bins Selected`;
    if (key === 'mobile.contextMenu.minHeight') return `min ${String(params?.height)}u`;
    return key;
  },
}));

vi.mock('@/shared/analytics/useMLTracking', () => ({
  mlTracking: {
    recordAction: vi.fn(),
    trackDeletion: vi.fn(),
    trackQuickCorrect: vi.fn(),
    trackBinsDeletion: vi.fn(),
  },
}));

describe('MultiBinContextMenu', () => {
  beforeEach(() => {
    resetAllStores();
    vi.clearAllMocks();
  });

  function addTestBin(targetLayerId: LayerId, x = 0): BinId {
    const { layout } = useLayoutStore.getState();
    const { addBin } = layoutCommands;
    addBin({
      layerId: targetLayerId,
      x: gridUnits(x),
      y: gridUnits(0),
      width: gridUnits(1),
      depth: gridUnits(1),
      height: heightUnits(3),
      category: layout.categories[0]?.id ?? categoryId('cat1'),
      label: '',
      notes: '',
    });
    return useLayoutStore.getState().layout.bins[0]?.id ?? binId('bin1');
  }

  function activeLayerId(): LayerId {
    return useLayoutStore.getState().layout.layers[0]?.id ?? layerId('layer1');
  }

  it('shows a layer stored at a fraction to two places in the layer picker', () => {
    const { layout } = useLayoutStore.getState();
    useLayoutStore.setState({
      layout: {
        ...layout,
        layers: [
          ...layout.layers,
          { id: layerId('tall'), name: 'Tall', height: heightUnits(80 / 7) },
        ],
      },
    });
    const stashed = addTestBin(STAGING_ID);
    render(<MultiBinContextMenu binIds={[stashed]} position={{ x: 0, y: 0 }} onClose={vi.fn()} />);

    fireEvent.click(screen.getByText('inspector.multi.layer'));
    expect(screen.getByText('min 11.43u')).toBeInTheDocument();
  });

  it('renders without crashing', () => {
    const firstBinId = addTestBin(activeLayerId());

    const onClose = vi.fn();
    render(
      <MultiBinContextMenu binIds={[firstBinId]} position={{ x: 0, y: 0 }} onClose={onClose} />
    );
  });

  it('offers expand to fit for bins placed on the grid', () => {
    const firstBinId = addTestBin(activeLayerId());

    render(
      <MultiBinContextMenu binIds={[firstBinId]} position={{ x: 0, y: 0 }} onClose={vi.fn()} />
    );
    expect(screen.getByText('mobile.binMenu.expandToFit')).toBeInTheDocument();
  });

  it('opens the merge dialog, and closes the menu with it', async () => {
    const onClose = vi.fn();
    addTestBin(activeLayerId());
    addTestBin(activeLayerId(), 1);
    const binIds = useLayoutStore.getState().layout.bins.map((bin) => bin.id);
    render(<MultiBinContextMenu binIds={binIds} position={{ x: 0, y: 0 }} onClose={onClose} />);
    fireEvent.click(screen.getByText('mobile.binMenu.mergeIntoOne'));
    const close = await screen.findByText('close merge');
    expect(onClose).not.toHaveBeenCalled();
    fireEvent.click(close);
    expect(onClose).toHaveBeenCalledOnce();
  });

  it('says so when the merge dialog does not load, and closes the menu with the message', async () => {
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
    mergeDialog.loads = false;
    onTestFinished(() => {
      mergeDialog.loads = true;
      logged.mockRestore();
    });
    const onClose = vi.fn();
    addTestBin(activeLayerId());
    addTestBin(activeLayerId(), 1);
    const binIds = useLayoutStore.getState().layout.bins.map((bin) => bin.id);
    render(<MultiBinContextMenu binIds={binIds} position={{ x: 0, y: 0 }} onClose={onClose} />);
    fireEvent.click(screen.getByText('mobile.binMenu.mergeIntoOne'));

    expect(await screen.findByRole('dialog', { name: 'errorBoundary.heading' })).toBeVisible();
    expect(onClose).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'common.cancel' }));
    expect(onClose).toHaveBeenCalledOnce();
  });

  it('hides expand to fit when every selected bin is stashed', () => {
    const firstBinId = addTestBin(STAGING_ID);

    render(
      <MultiBinContextMenu binIds={[firstBinId]} position={{ x: 0, y: 0 }} onClose={vi.fn()} />
    );
    expect(screen.queryByText('mobile.binMenu.expandToFit')).not.toBeInTheDocument();
  });
});
