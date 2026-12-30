import { useState } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { RightPanel } from '@/shell/RightPanel';
import { useLayoutStore, useSelectionStore, useViewStore } from '@/core/store';
import { binId, designId, gridUnits, mm } from '@/core/types';
import { resetCustomBinsCache } from '@/features/bin-designer/hooks/useCustomBins';
import { upsertRegistryEntry } from '@/features/bin-designer/store/customBinRegistry';
// The shell composition root feeds the registry's split switches to the layout.
import '@/shell/registrations/LinkedRiseRegistration';
import { useCopyBinList } from '@/features/print-export/hooks/useCopyBinList';
import { usePrintList } from '@/features/print-export/hooks/usePrintList';
import type * as PrintListHook from '@/features/print-export/hooks/usePrintList';
import { createTestBin, createTestLayout, resetAllStores } from '@/test/testUtils';
import { BinListSection } from '.';

vi.mock('@/features/print-export/hooks/usePrintList', async (importOriginal) => {
  const actual = await importOriginal<typeof PrintListHook>();
  return { ...actual, usePrintList: vi.fn(actual.usePrintList) };
});

const small = createTestBin({ id: binId('small'), width: gridUnits(1), depth: gridUnits(1) });
const long = createTestBin({
  id: binId('long'),
  x: gridUnits(2),
  width: gridUnits(6),
  depth: gridUnits(1),
});
const layout = createTestLayout({ printBedSize: mm(180), bins: [small, long] });

beforeEach(() => {
  resetAllStores();
  vi.clearAllMocks();
  localStorage.clear();
  resetCustomBinsCache();
  useLayoutStore.setState({ layout });
  useViewStore.setState({ rightPanelCollapsed: false });
});

describe('BinListSection', () => {
  function Section() {
    const [printListExpanded, setPrintListExpanded] = useState(true);
    const [expandedSplitRow, setExpandedSplitRow] = useState<number | null>(null);
    const { copied, copyBinList } = useCopyBinList();
    return (
      <BinListSection
        layout={layout}
        printListExpanded={printListExpanded}
        setPrintListExpanded={setPrintListExpanded}
        expandedSplitRow={expandedSplitRow}
        setExpandedSplitRow={setExpandedSplitRow}
        copied={copied}
        copyBinList={copyBinList}
      />
    );
  }

  it('lists the bins of the layout and counts them in the header', () => {
    render(<Section />);

    expect(screen.getByRole('button', { name: /^Bin list/ })).toHaveTextContent('2');
    expect(screen.getByText('1×1')).toBeInTheDocument();
    expect(screen.getByText('6×1')).toBeInTheDocument();
  });

  it('selects the bins of a row, and opens its split preview when it needs one', () => {
    render(<Section />);

    fireEvent.click(screen.getByText('1×1'));
    expect(useSelectionStore.getState().selectedBinIds).toEqual([small.id]);
    expect(screen.queryByText('Split into 2 pieces')).not.toBeInTheDocument();

    fireEvent.click(screen.getByText('6×1'));
    expect(useSelectionStore.getState().selectedBinIds).toEqual([long.id]);
    expect(screen.getByText('Split into 2 pieces')).toBeInTheDocument();
  });

  it('marks a row that splits, has notes and custom properties, and names its category', () => {
    const marked = { ...long, label: 'Screws', notes: 'M3', customProperties: { SKU: 'A1' } };
    useLayoutStore.setState({ layout: { ...layout, bins: [marked] } });
    render(<Section />);

    expect(screen.getByLabelText('Click to see split preview')).toBeInTheDocument();
    expect(screen.getByLabelText('Has notes')).toBeInTheDocument();
    expect(screen.getByLabelText('Has custom properties')).toBeInTheDocument();
    expect(screen.getByRole('img', { name: layout.categories[0].name })).toBeInTheDocument();
  });

  it('warns about a bin whose design prints it in one piece past the bed', () => {
    const linkedDesignId = designId('kept-whole');
    upsertRegistryEntry({
      id: linkedDesignId,
      name: 'Kept whole',
      width: 6,
      depth: 1,
      height: 3,
      splitToFitBed: false,
      updatedAt: '2026-11-12T00:00:00.000Z',
    });
    useLayoutStore.setState({ layout: { ...layout, bins: [{ ...long, linkedDesignId }] } });
    render(<Section />);

    expect(screen.getByText('Exceeds print size, prints in one piece')).toBeInTheDocument();
    expect(screen.queryByLabelText('Click to see split preview')).not.toBeInTheDocument();
  });
});

describe('BinListSection in the right panel', () => {
  const addBin = () =>
    act(() => {
      useLayoutStore.setState({
        layout: { ...layout, bins: [...layout.bins, createTestBin({ id: binId('new') })] },
      });
    });

  it('builds no list while the panel is collapsed, and the current one when it opens', () => {
    useViewStore.setState({ rightPanelCollapsed: true });
    render(<RightPanel />);
    addBin();
    expect(usePrintList).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: 'Expand right panel' }));

    expect(usePrintList).toHaveBeenCalled();
    expect(screen.getByRole('button', { name: /^Bin list/ })).toHaveTextContent('3');
  });

  it('builds no list while the panel shows the history', () => {
    render(<RightPanel />);
    fireEvent.click(screen.getByRole('tab', { name: 'History' }));
    vi.mocked(usePrintList).mockClear();

    addBin();

    expect(usePrintList).not.toHaveBeenCalled();
  });
});
