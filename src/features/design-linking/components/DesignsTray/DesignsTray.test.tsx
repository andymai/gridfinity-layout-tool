import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { ok } from '@/core/result';
import { useToastStore } from '@/core/store/toast';
import { designId } from '@/core/types';
import type * as RoutingModule from '@/shared/hooks/useDesignerRouting';
import type { TrayDesign, TrayDesigns } from '../../hooks/useTrayDesigns';
import { DesignsTray } from './DesignsTray';

const state = vi.hoisted(() => ({
  value: null as TrayDesigns | null,
  query: '',
}));
const bin = vi.hoisted(() => ({
  loadDesign: vi.fn(),
  startTrayPlacement: vi.fn(),
}));
const routing = vi.hoisted(() => ({
  navigateToDesign: vi.fn(),
  navigateToDesigner: vi.fn(),
}));

vi.mock('../../hooks/useTrayDesigns', () => ({
  useTrayDesigns: (query: string) => {
    state.query = query;
    return state.value;
  },
}));
vi.mock('@/features/bin-designer', () => ({
  isLayoutPlaceableDesign: () => true,
  loadDesign: bin.loadDesign,
  startTrayPlacement: bin.startTrayPlacement,
}));
vi.mock('@/shared/hooks/useDesignerRouting', async (importOriginal) => ({
  ...(await importOriginal<typeof RoutingModule>()),
  useDesignerRouting: () => routing,
}));

function tile(name: string, overrides: Partial<TrayDesign> = {}): TrayDesign {
  return {
    id: designId(name.toLowerCase().replace(/\s+/g, '-')),
    name,
    thumbnail: null,
    width: 2,
    depth: 1,
    height: 3,
    updatedAt: '2026-12-01T00:00:00.000Z',
    inLayout: 0,
    fits: true,
    ...overrides,
  };
}

function listed(designs: TrayDesign[] | null, total = designs?.length ?? 0): TrayDesigns {
  return { designs, total, failed: false };
}

const renderTray = () => render(<DesignsTray tabs={<div role="tablist" aria-label="Strip" />} />);

describe('DesignsTray', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useToastStore.setState({ toasts: [] });
    state.value = listed([tile('Pen cup', { inLayout: 2 }), tile('Bit tray')]);
  });

  it('shows each design with its size, and counts the bins in the layout', () => {
    renderTray();
    expect(screen.getByRole('tablist', { name: 'Strip' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Place "Pen cup"' })).toHaveAccessibleDescription(
      '2 in this layout'
    );
    expect(
      screen.getByRole('button', { name: 'Place "Bit tray"' })
    ).not.toHaveAccessibleDescription();
    expect(screen.getAllByText('2×1×3u')).toHaveLength(2);
  });

  it('starts placement for the design that is clicked', async () => {
    const design = { id: designId('bit-tray'), name: 'Bit tray' };
    bin.loadDesign.mockResolvedValue(ok(design));
    renderTray();
    fireEvent.click(screen.getByRole('button', { name: 'Place "Bit tray"' }));
    await waitFor(() => expect(bin.startTrayPlacement).toHaveBeenCalledOnce());
    expect(bin.loadDesign).toHaveBeenCalledWith('bit-tray');
    expect(bin.startTrayPlacement.mock.calls[0]?.[0]).toBe(design);
  });

  it('keeps a design that is too big for the drawer, with the reason, and places nothing', () => {
    state.value = listed([tile('Long ruler box', { fits: false, width: 9 })]);
    renderTray();
    const button = screen.getByRole('button', { name: 'Place "Long ruler box"' });
    expect(button).toHaveAttribute('aria-disabled', 'true');
    expect(button).toHaveAccessibleDescription('Larger than the drawer');
    fireEvent.click(button);
    expect(bin.loadDesign).not.toHaveBeenCalled();
  });

  it('searches by name, and says when nothing matches', () => {
    renderTray();
    fireEvent.change(screen.getByRole('textbox', { name: 'Search designs' }), {
      target: { value: 'drawer' },
    });
    expect(state.query).toBe('drawer');

    state.value = listed([], 2);
    fireEvent.change(screen.getByRole('textbox', { name: 'Search designs' }), {
      target: { value: 'drawer ' },
    });
    expect(screen.getByText('No design matches "drawer".')).toBeInTheDocument();
  });

  it('opens a design in the designer from its menu', () => {
    renderTray();
    fireEvent.click(screen.getByRole('button', { name: 'More for "Bit tray"' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Open in designer' }));
    expect(routing.navigateToDesign).toHaveBeenCalledWith('bit-tray');
  });

  it('offers a new design when there are none, with no search field', () => {
    state.value = listed([]);
    renderTray();
    expect(screen.getByText('Design a custom bin and it shows up here.')).toBeInTheDocument();
    expect(screen.queryByRole('textbox', { name: 'Search designs' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'New design' }));
    expect(routing.navigateToDesigner).toHaveBeenCalledOnce();
  });

  it('says so when the designs could not load', () => {
    state.value = { designs: null, total: 0, failed: true };
    renderTray();
    expect(screen.getByText('Your designs could not load.')).toBeInTheDocument();
  });
});
