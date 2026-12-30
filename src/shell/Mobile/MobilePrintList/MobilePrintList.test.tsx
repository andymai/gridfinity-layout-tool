import { describe, it, expect, beforeEach, vi } from 'vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { MobilePrintList } from './MobilePrintList';
import { createTestBin, resetAllStores } from '@/test/testUtils';
import { useLayoutStore, useToastStore } from '@/core/store';
import { categoryId, designId, gridUnits, mm } from '@/core/types';
import { trackEvent } from '@/shared/analytics/posthog';
import type * as Posthog from '@/shared/analytics/posthog';
import { useLabelPlateCounts } from '@/shared/hooks/useLabelPlateCounts';
import { resetCustomBinsCache } from '@/features/bin-designer/hooks/useCustomBins';
import { upsertRegistryEntry } from '@/features/bin-designer/store/customBinRegistry';
// The shell composition root feeds the registry's split switches to the layout.
import '@/shell/registrations/LinkedRiseRegistration';

vi.mock('@/features/print-export', () => ({
  PrintList: () => <div data-testid="print-list" />,
}));

vi.mock('@/shared/analytics/posthog', async (orig) => ({
  ...(await orig<typeof Posthog>()),
  trackEvent: vi.fn(),
}));

vi.mock('@/shared/hooks/useLabelPlateCounts', () => ({ useLabelPlateCounts: vi.fn() }));

describe('MobilePrintList', () => {
  beforeEach(() => {
    resetAllStores();
    vi.clearAllMocks();
    vi.mocked(useLabelPlateCounts).mockReturnValue(new Map());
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

  it('puts the warnings below the row, not in the column with the count and the filament', () => {
    const id = designId('long');
    upsertRegistryEntry({
      id,
      name: 'Long',
      width: 5,
      depth: 2,
      height: 3,
      splitToFitBed: false,
      updatedAt: '2026-11-12T00:00:00.000Z',
    });
    const { layout } = useLayoutStore.getState();
    const bin = createTestBin({
      width: gridUnits(5),
      depth: gridUnits(2),
      layerId: layout.layers[0].id,
      category: layout.categories[0].id,
      linkedDesignId: id,
      notes: 'M3',
      customProperties: { SKU: 'A1' },
    });
    vi.mocked(useLabelPlateCounts).mockReturnValue(
      new Map([
        [bin.id, { plateSet: null, tabsWithoutText: true, blankCaptionTakesBinLabel: false }],
      ])
    );
    useLayoutStore.setState({ layout: { ...layout, printBedSize: mm(180), bins: [bin] } });

    render(<MobilePrintList />);

    const column = screen.getByText('×1').parentElement;
    const row = column?.parentElement;
    expect(column).toHaveTextContent(/~[\d.]+m/);
    expect(row).toContainElement(screen.getByLabelText('Has custom properties'));
    for (const text of ['Label tabs are blank', 'Exceeds print size, prints in one piece']) {
      const warning = screen.getByText(text);
      expect(column).not.toContainElement(warning);
      expect(row?.compareDocumentPosition(warning)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
      expect(row?.parentElement).toContainElement(warning);
    }
  });

  it('marks a row that splits and has notes and custom properties', () => {
    const { layout } = useLayoutStore.getState();
    const bin = createTestBin({
      width: gridUnits(6),
      depth: gridUnits(1),
      layerId: layout.layers[0].id,
      category: layout.categories[0].id,
      label: 'Screws',
      notes: 'M3',
      customProperties: { SKU: 'A1' },
    });
    useLayoutStore.setState({ layout: { ...layout, printBedSize: mm(180), bins: [bin] } });

    render(<MobilePrintList />);

    expect(screen.getByText('Split')).toBeInTheDocument();
    expect(screen.getByLabelText('Has notes')).toBeInTheDocument();
    expect(screen.getByLabelText('Has custom properties')).toBeInTheDocument();
  });

  it('names the category of a row, which the dot alone shows by color', () => {
    const { layout } = useLayoutStore.getState();
    const tools = { id: categoryId('tools'), name: 'Tools', color: '#FF6B6B' };
    const bin = createTestBin({ layerId: layout.layers[0].id, category: tools.id });
    useLayoutStore.setState({ layout: { ...layout, categories: [tools], bins: [bin] } });

    render(<MobilePrintList />);

    expect(screen.getByRole('img', { name: 'Tools' })).toHaveStyle({ backgroundColor: '#FF6B6B' });
    expect(screen.getByRole('button', { name: /^Tools 1×1/ })).toBeInTheDocument();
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
      events: [['ui.layoutExported', { format: 'tsv' }]],
    },
    {
      name: 'keeps the copy label and says so when the clipboard refuses the list',
      writeText: () => Promise.reject(new DOMException('denied', 'NotAllowedError')),
      button: 'Copy',
      toasts: ["Couldn't copy the list."],
      events: [],
    },
  ])('$name', async ({ writeText, button, toasts, events }) => {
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
    expect(vi.mocked(trackEvent).mock.calls).toEqual(events);
  });
});
