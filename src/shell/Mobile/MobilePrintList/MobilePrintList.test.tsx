import { describe, it, expect, beforeEach, vi } from 'vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { MobilePrintList } from './MobilePrintList';
import { createTestBin, resetAllStores } from '@/test/testUtils';
import { useLayoutStore, useToastStore } from '@/core/store';
import { designId, gridUnits, mm } from '@/core/types';
import { resetCustomBinsCache } from '@/features/bin-designer/hooks/useCustomBins';
import { upsertRegistryEntry } from '@/features/bin-designer/store/customBinRegistry';
// The shell composition root feeds the registry's split switches to the layout.
import '@/shell/registrations/LinkedRiseRegistration';

vi.mock('@/features/print-export', () => ({
  PrintList: () => <div data-testid="print-list" />,
}));

describe('MobilePrintList', () => {
  beforeEach(() => {
    resetAllStores();
    vi.clearAllMocks();
    localStorage.clear();
    resetCustomBinsCache();
  });

  it('renders without crashing', () => {
    render(<MobilePrintList />);
  });

  it('counts one bin and one piece in the singular', () => {
    const { layout } = useLayoutStore.getState();
    const bin = createTestBin({
      layerId: layout.layers[0].id,
      category: layout.categories[0].id,
    });
    useLayoutStore.setState({ layout: { ...layout, bins: [bin] } });

    render(<MobilePrintList />);

    expect(screen.getByText('1 bin · 1 piece')).toBeInTheDocument();
  });

  it('marks a bin whose design prints it in one piece past the bed, with no piece count', () => {
    const id = designId('long');
    upsertRegistryEntry({
      id,
      name: 'Long',
      width: 6,
      depth: 1,
      height: 3,
      splitToFitBed: false,
      updatedAt: '2026-11-12T00:00:00.000Z',
    });
    const layout = useLayoutStore.getState().layout;
    const bin = createTestBin({
      width: gridUnits(6),
      depth: gridUnits(1),
      layerId: layout.layers[0].id,
      category: layout.categories[0].id,
      linkedDesignId: id,
    });
    useLayoutStore.setState({ layout: { ...layout, printBedSize: mm(180), bins: [bin] } });

    render(<MobilePrintList />);

    expect(screen.getByText('Exceeds print size, prints in one piece')).toBeInTheDocument();
    expect(screen.queryByText('Split')).not.toBeInTheDocument();
  });

  it.each([
    { grid: 'a square grid', gridUnitMmY: undefined, size: '84×126' },
    { grid: 'a grid that is not square', gridUnitMmY: mm(21), size: '84×63' },
  ])('copies the true sizes of $grid', ({ gridUnitMmY, size }) => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } });
    const { layout } = useLayoutStore.getState();
    const bin = createTestBin({
      width: gridUnits(2),
      depth: gridUnits(3),
      layerId: layout.layers[0].id,
      category: layout.categories[0].id,
    });
    useLayoutStore.setState({ layout: { ...layout, gridUnitMmY, bins: [bin] } });
    render(<MobilePrintList />);

    fireEvent.click(screen.getByRole('button', { name: 'Copy' }));

    expect(writeText).toHaveBeenCalledWith(expect.stringContaining(`\t2×3\t${size}\t`));
  });

  it.each([
    {
      name: 'marks the list as copied when the clipboard takes it',
      writeText: () => Promise.resolve(),
      button: 'Copied!',
      toasts: [],
    },
    {
      name: 'keeps the copy label and says so when the clipboard refuses the list',
      writeText: () => Promise.reject(new DOMException('denied', 'NotAllowedError')),
      button: 'Copy',
      toasts: ["Couldn't copy the list."],
    },
  ])('$name', async ({ writeText, button, toasts }) => {
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } });
    const { layout } = useLayoutStore.getState();
    const bin = createTestBin({
      layerId: layout.layers[0].id,
      category: layout.categories[0].id,
    });
    useLayoutStore.setState({ layout: { ...layout, bins: [bin] } });
    render(<MobilePrintList />);

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Copy' }));
    });

    expect(screen.getByRole('button', { name: button })).toBeInTheDocument();
    expect(useToastStore.getState().toasts.map((toast) => toast.message)).toEqual(toasts);
  });
});
