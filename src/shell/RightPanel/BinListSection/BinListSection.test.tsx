import { useState } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { RightPanel } from '@/shell/RightPanel';
import { useLayoutStore, useSelectionStore, useViewStore } from '@/core/store';
import { binId, gridUnits, mm } from '@/core/types';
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
  useLayoutStore.setState({ layout });
  useViewStore.setState({ rightPanelCollapsed: false });
});

describe('BinListSection', () => {
  function Section() {
    const [printListExpanded, setPrintListExpanded] = useState(true);
    const [expandedSplitRow, setExpandedSplitRow] = useState<number | null>(null);
    const [copyFeedback, setCopyFeedback] = useState(false);
    return (
      <BinListSection
        layout={layout}
        printListExpanded={printListExpanded}
        setPrintListExpanded={setPrintListExpanded}
        expandedSplitRow={expandedSplitRow}
        setExpandedSplitRow={setExpandedSplitRow}
        copyFeedback={copyFeedback}
        setCopyFeedback={setCopyFeedback}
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
