import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { ok } from '@/core/result';
import { useBinExampleGalleryStore } from '@/core/store/binExampleGallery';
import { useToastStore } from '@/core/store/toast';
import { useInteractionStore } from '@/core/store/interaction';
import { resetAllStores } from '@/test/testUtils';
import { designId, gridUnits, heightUnits } from '@/core/types';
import type * as RoutingModule from '@/shared/hooks/useDesignerRouting';
import type { TrayDesign, TrayDesigns } from '../../hooks/useTrayDesigns';
import {
  requestTraySearchFocus,
  takeTraySearchFocus,
} from '@/features/design-linking/hooks/traySearchFocus';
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
    resetAllStores();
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
    expect(useInteractionStore.getState().newDesignDraw).toBe(true);
    expect(routing.navigateToDesigner).not.toHaveBeenCalled();
  });

  it('starts the list with a New design card that arms the draw', () => {
    useInteractionStore.getState().setPaintSize({ width: 2, depth: 2 });
    renderTray();
    const items = within(screen.getByRole('list', { name: 'Designs' })).getAllByRole('listitem');
    const first = items[0];
    if (first === undefined) throw new Error('empty list');
    const card = within(first).getByRole('button', { name: 'New design' });
    expect(items[1]).toHaveAttribute('data-tray-design', 'pen-cup');
    fireEvent.click(card);
    expect(useInteractionStore.getState().newDesignDraw).toBe(true);
    expect(useInteractionStore.getState().paintSize).toBeNull();
    expect(bin.loadDesign).not.toHaveBeenCalled();
  });

  it('ends the list with a card that opens the community gallery', () => {
    renderTray();
    const items = within(screen.getByRole('list', { name: 'Designs' })).getAllByRole('listitem');
    expect(items).toHaveLength(4);
    const last = items.at(-1);
    if (last === undefined) throw new Error('empty list');
    const card = within(last).getByRole('button', {
      name: 'Browse community designs',
    });
    expect(card).toHaveTextContent('Browse community designs');
    fireEvent.click(card);
    expect(useBinExampleGalleryStore.getState()).toMatchObject({
      isOpen: true,
      requestedTab: 'community',
    });
  });

  it('is a native button in the tab order, and does not drag the card', () => {
    renderTray();
    const card = screen.getByRole('button', { name: 'Browse community designs' });
    expect(card.tagName).toBe('BUTTON');
    expect(card).not.toHaveAttribute('tabindex', '-1');
    fireEvent.pointerDown(card, {
      pointerId: 1,
      isPrimary: true,
      button: 0,
      pointerType: 'mouse',
      clientX: 10,
      clientY: 10,
    });
    act(() => {
      document.body.dispatchEvent(
        new PointerEvent('pointermove', {
          pointerId: 1,
          pointerType: 'mouse',
          buttons: 1,
          clientX: 10,
          clientY: 60,
          bubbles: true,
        })
      );
    });
    expect(bin.loadDesign).not.toHaveBeenCalled();
    expect(document.querySelector('[data-tray-drag-chip]')).toBeNull();
    expect(useInteractionStore.getState().placement).toBeNull();
  });

  it('shows no community card while a search matches nothing', () => {
    state.value = listed([], 2);
    renderTray();
    fireEvent.change(screen.getByRole('textbox', { name: 'Search designs' }), {
      target: { value: 'drawer' },
    });
    expect(screen.getByText('No design matches "drawer".')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Browse community designs' })).toBeNull();
  });

  it('offers the community gallery next to a new design when there are none', () => {
    state.value = listed([]);
    renderTray();
    expect(screen.getByRole('button', { name: 'New design' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Browse community designs' }));
    expect(useBinExampleGalleryStore.getState()).toMatchObject({
      isOpen: true,
      requestedTab: 'community',
    });
  });

  it('says so when the designs could not load', () => {
    state.value = { designs: null, total: 0, failed: true };
    renderTray();
    expect(screen.getByText('Your designs could not load.')).toBeInTheDocument();
  });

  describe('drag', () => {
    const card = (name = 'Bit tray') => screen.getByRole('button', { name: `Place "${name}"` });
    const chip = () => document.querySelector('[data-tray-drag-chip]');
    const placement = () => useInteractionStore.getState().placement;
    const fire = (
      type: 'pointermove' | 'pointerup' | 'pointercancel',
      x: number,
      y: number,
      target: EventTarget = document.body
    ) =>
      act(() => {
        target.dispatchEvent(
          new PointerEvent(type, {
            pointerId: 1,
            pointerType: 'mouse',
            buttons: type === 'pointermove' ? 1 : 0,
            clientX: x,
            clientY: y,
            bubbles: true,
          })
        );
      });
    const press = (name?: string) =>
      fireEvent.pointerDown(card(name), {
        pointerId: 1,
        isPrimary: true,
        button: 0,
        pointerType: 'mouse',
        clientX: 10,
        clientY: 10,
      });
    const dragOut = async () => {
      press();
      fire('pointermove', 10, 40);
      await waitFor(() => expect(placement()?.drag).toBe(true));
    };

    beforeEach(() => {
      useInteractionStore.setState({ placement: null });
      bin.loadDesign.mockResolvedValue(ok({ id: designId('bit-tray'), name: 'Bit tray' }));
      bin.startTrayPlacement.mockImplementation(
        (_design: unknown, _t: unknown, options?: { drag?: boolean }) => {
          useInteractionStore
            .getState()
            .startPlacement(
              { source: 'tray', layoutId: null, name: 'Bit tray', height: heightUnits(3) },
              { x: gridUnits(0), y: gridUnits(0), width: gridUnits(2), depth: gridUnits(1) },
              options
            );
          return true;
        }
      );
    });

    it('starts a drag once the press moves past a few pixels, with a chip at the pointer', async () => {
      renderTray();
      press();
      fire('pointermove', 12, 12);
      expect(chip()).toBeNull();
      fire('pointermove', 10, 40);
      await waitFor(() => expect(bin.startTrayPlacement).toHaveBeenCalledOnce());
      expect(bin.startTrayPlacement.mock.calls[0]?.[2]).toEqual({ drag: true });
      expect(chip()).toHaveTextContent('Bit tray');
      expect(card()).toHaveClass('opacity-50');
    });

    it('cancels the drag when the pointer is released away from the grid', async () => {
      renderTray();
      await dragOut();
      fire('pointerup', 10, 40);
      expect(placement()).toBeNull();
      expect(chip()).toBeNull();
    });

    it('hides the chip over the grid, where the ghost shows', async () => {
      const grid = document.createElement('div');
      grid.setAttribute('data-placement-area', '');
      document.body.append(grid);
      renderTray();
      await dragOut();
      fire('pointermove', 200, 100, grid);
      expect(chip()).toBeNull();
      fire('pointermove', 10, 40);
      expect(chip()).not.toBeNull();
      grid.remove();
    });

    it('stops following the pointer when Esc ends placement', async () => {
      renderTray();
      await dragOut();
      act(() => useInteractionStore.getState().endPlacement());
      fire('pointermove', 20, 50);
      expect(chip()).toBeNull();
    });

    it('takes no click from a drag that ends on its own card', async () => {
      renderTray();
      await dragOut();
      fire('pointerup', 10, 10, card());
      fireEvent.click(card());
      await act(async () => {});
      expect(bin.startTrayPlacement).toHaveBeenCalledOnce();
    });

    it('places with a click when the press does not move', async () => {
      renderTray();
      press();
      fire('pointerup', 10, 10, card());
      fireEvent.click(card());
      await waitFor(() => expect(bin.startTrayPlacement).toHaveBeenCalledOnce());
      expect(bin.startTrayPlacement.mock.calls[0]?.[2]).toBeUndefined();
    });

    it('frees a touch pointer from the card, so the grid sees the finger', () => {
      renderTray();
      const captured = vi.spyOn(Element.prototype, 'hasPointerCapture').mockReturnValue(true);
      const release = vi.spyOn(Element.prototype, 'releasePointerCapture');
      fireEvent.pointerDown(card(), { pointerId: 1, isPrimary: true, pointerType: 'touch' });
      const name = within(card()).getByText('Bit tray');
      fire('pointermove', 10, 12, name);
      expect(release).toHaveBeenCalledWith(1);
      expect(release.mock.contexts[0]).toBe(name);
      captured.mockRestore();
      release.mockRestore();
    });

    it('does not drag a design that is too big for the drawer', async () => {
      state.value = listed([tile('Long ruler box', { fits: false })]);
      renderTray();
      press('Long ruler box');
      fire('pointermove', 10, 60);
      await act(async () => {});
      expect(bin.startTrayPlacement).not.toHaveBeenCalled();
      expect(chip()).toBeNull();
    });

    // The grid at the release: 400 by 200 px, with its top left at (100, 20).
    const gridArea = () => {
      const grid = document.createElement('div');
      grid.setAttribute('data-placement-area', '');
      grid.getBoundingClientRect = () =>
        ({ left: 100, top: 20, width: 400, height: 200 }) as DOMRect;
      document.body.append(grid);
      return grid;
    };

    it('keeps a release over the grid for the placement layer, while it loads', async () => {
      const grid = gridArea();
      renderTray();
      await dragOut();
      fire('pointerup', 200, 120, grid);
      expect(placement()).toMatchObject({ drag: true, release: { x: 0.25, y: 0.5 } });
      expect(chip()).toBeNull();
      grid.remove();
    });

    it('keeps a release over the grid until the design loads', async () => {
      const grid = gridArea();
      let resolve: (value: unknown) => void = () => {};
      bin.loadDesign.mockReturnValue(new Promise((r) => (resolve = r)));
      renderTray();
      press();
      fire('pointermove', 10, 40);
      fire('pointerup', 200, 120, grid);
      expect(placement()).toBeNull();
      expect(chip()).toBeNull();
      await act(async () => resolve(ok({ id: designId('bit-tray'), name: 'Bit tray' })));
      expect(placement()).toMatchObject({ drag: true, release: { x: 0.25, y: 0.5 } });
      grid.remove();
    });

    it('starts no placement when the tray goes away before the design loads', async () => {
      let resolve: (value: unknown) => void = () => {};
      bin.loadDesign.mockReturnValue(new Promise((r) => (resolve = r)));
      const { unmount } = renderTray();
      press();
      fire('pointermove', 10, 40);
      unmount();
      await act(async () => resolve(ok({ id: designId('bit-tray'), name: 'Bit tray' })));
      expect(bin.startTrayPlacement).not.toHaveBeenCalled();
      expect(placement()).toBeNull();
    });

    it('cancels a drag whose release went unseen outside the window', async () => {
      renderTray();
      await dragOut();
      act(() => {
        window.dispatchEvent(
          new PointerEvent('pointermove', {
            pointerId: 1,
            pointerType: 'mouse',
            buttons: 0,
            clientX: 30,
            clientY: 60,
          })
        );
      });
      expect(placement()).toBeNull();
      expect(chip()).toBeNull();
    });

    it('leaves placement open for clicks when the tray goes away mid-drag', async () => {
      const { unmount } = renderTray();
      await dragOut();
      unmount();
      expect(placement()).not.toBeNull();
      expect(placement()?.drag).toBeUndefined();
    });
  });

  describe('a request for the search focus', () => {
    beforeEach(() => {
      takeTraySearchFocus();
    });

    it('focuses the search field once the designs load', () => {
      state.value = listed(null);
      requestTraySearchFocus();
      const view = renderTray();
      state.value = listed([tile('Bit tray')]);
      view.rerender(<DesignsTray tabs={<div role="tablist" aria-label="Strip" />} />);
      expect(screen.getByRole('textbox', { name: 'Search designs' })).toHaveFocus();
      expect(takeTraySearchFocus()).toBe(false);
    });

    it('takes no focus without a request', () => {
      renderTray();
      expect(screen.getByRole('textbox', { name: 'Search designs' })).not.toHaveFocus();
    });

    it('drops the request when there is no search field', () => {
      state.value = listed([]);
      requestTraySearchFocus();
      renderTray();
      expect(takeTraySearchFocus()).toBe(false);
    });
  });
});
