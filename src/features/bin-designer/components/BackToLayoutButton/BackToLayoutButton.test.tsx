import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { useLayoutStore, useLibraryStore } from '@/core/store';
import { clearDesignOrigin, setDesignOrigin } from '@/core/store/designOrigin';
import { binId, layoutId } from '@/core/types';
import type { BinId, LayoutId } from '@/core/types';
import { createDefaultLibrary } from '@/core/store/library';
import { createTestLayout, resetAllStores } from '@/test/testUtils';
import { useDesignerStore } from '../../store/designer';
import { BackToLayoutButton } from './BackToLayoutButton';

const focus = vi.hoisted(() => ({
  bin: vi.fn<(layout: LayoutId, bin: BinId) => Promise<void>>(),
}));
vi.mock('@/shared/hooks/useFocusBin', () => ({ useFocusBin: () => focus.bin }));
const handoff = vi.hoisted(() => vi.fn());
vi.mock('@/shared/analytics/posthog/handoffEvents', () => ({ trackDesignHandoff: handoff }));

const KITCHEN = layoutId('kitchen');
const GARAGE = layoutId('garage');

function openLayout(id: LayoutId, name: string): void {
  useLayoutStore.setState({ activeLayoutId: id, layout: createTestLayout({ name }) });
}

function cameFrom(designId: string | null, layout: LayoutId = KITCHEN): void {
  setDesignOrigin({ layoutId: layout, binId: binId('bin-1'), designId });
}

const back = () => screen.queryByRole('button', { name: /^Back to / });

describe('BackToLayoutButton', () => {
  beforeEach(() => {
    resetAllStores();
    clearDesignOrigin();
    focus.bin.mockReset().mockResolvedValue(undefined);
    handoff.mockReset();
    window.history.pushState(null, '', '/designer?id=deep');
    useDesignerStore.setState({ currentDesignId: 'deep' });
    openLayout(KITCHEN, 'Kitchen drawer');
    const library = createDefaultLibrary(KITCHEN, 'Kitchen drawer');
    useLibraryStore.setState({
      library: {
        ...library,
        entries: [...library.entries, { ...library.entries[0], id: GARAGE, name: 'Garage wall' }],
      },
    });
  });

  it('names the layout of the bin that opened the design', () => {
    cameFrom('deep');
    render(<BackToLayoutButton />);
    expect(back()).toHaveAccessibleName('Back to Kitchen drawer');
    expect(back()).toHaveTextContent('Kitchen drawer');
  });

  it('names a layout that is not open from the library', () => {
    cameFrom('deep', GARAGE);
    render(<BackToLayoutButton />);
    expect(back()).toHaveAccessibleName('Back to Garage wall');
  });

  it('follows a rename of the open layout', () => {
    cameFrom('deep');
    render(<BackToLayoutButton />);
    act(() => openLayout(KITCHEN, 'Bench drawer'));
    expect(back()).toHaveAccessibleName('Back to Bench drawer');
  });

  it.each([
    ['no bin opened the designer', () => undefined],
    ['the bin opened another design', () => cameFrom('other')],
    [
      'the new design has no id yet',
      () => {
        cameFrom(null);
        useDesignerStore.setState({ currentDesignId: null });
      },
    ],
    ['the layout is gone', () => cameFrom('deep', layoutId('gone'))],
  ])('shows nothing when %s', (_case, arrange) => {
    arrange();
    render(<BackToLayoutButton />);
    expect(back()).toBeNull();
  });

  it('opens the layout with the bin selected', async () => {
    cameFrom('deep');
    render(<BackToLayoutButton />);
    fireEvent.click(back() as HTMLElement);

    await waitFor(() => expect(window.location.pathname).toBe('/'));
    expect(focus.bin).toHaveBeenCalledWith(KITCHEN, 'bin-1');
    expect(handoff.mock.calls).toEqual([['back_to_layout']]);
  });

  it('opens the layout in one history entry', async () => {
    cameFrom('deep');
    const entries = window.history.length;
    render(<BackToLayoutButton />);
    fireEvent.click(back() as HTMLElement);

    await waitFor(() => expect(window.location.pathname).toBe('/'));
    expect(window.history.length).toBe(entries + 1);
  });

  it('switches to the layout of the bin first, in one history entry', async () => {
    cameFrom('deep', GARAGE);
    focus.bin.mockImplementation(async (id) => {
      openLayout(id, 'Garage wall');
      window.history.pushState(null, '', '/l/garage/garage-wall');
    });
    const entries = window.history.length;
    const left = vi.fn();
    window.addEventListener('popstate', left);
    render(<BackToLayoutButton />);
    fireEvent.click(back() as HTMLElement);

    await waitFor(() => expect(left).toHaveBeenCalled());
    window.removeEventListener('popstate', left);
    expect(focus.bin).toHaveBeenCalledWith(GARAGE, 'bin-1');
    expect(window.location.pathname).toBe('/l/garage/garage-wall');
    expect(window.history.length).toBe(entries + 1);
  });

  it('stays in the designer when the switch fails', async () => {
    cameFrom('deep', GARAGE);
    render(<BackToLayoutButton />);
    fireEvent.click(back() as HTMLElement);

    await waitFor(() => expect(focus.bin).toHaveBeenCalled());
    await Promise.resolve();
    expect(window.location.pathname).toBe('/designer');
    expect(handoff).not.toHaveBeenCalled();
  });

  it('shows only the arrow, with a touch target, in the tablet header', () => {
    cameFrom('deep');
    render(<BackToLayoutButton compact />);
    expect(back()).toHaveAccessibleName('Back to Kitchen drawer');
    expect(back()).toHaveTextContent('');
    expect(back()?.className).toContain('min-h-[44px]');
  });
});
