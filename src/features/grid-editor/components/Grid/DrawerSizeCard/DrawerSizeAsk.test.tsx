import { describe, it, expect, beforeEach, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { useLayoutStore } from '@/core/store/layout';
import { resetAllStores } from '@/test/testUtils';
import { DrawerSizeAsk } from '@/features/grid-editor/components/Grid/DrawerSizeCard';

const trackPrompt = vi.hoisted(() => vi.fn());
vi.mock('@/shared/analytics/posthog', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  trackDrawerSizePrompt: trackPrompt,
}));

describe('DrawerSizeAsk', () => {
  beforeEach(() => {
    resetAllStores();
    trackPrompt.mockClear();
  });

  it('reports that it was shown', () => {
    const onShown = vi.fn();
    render(<DrawerSizeAsk onShown={onShown} onDone={vi.fn()} />);

    expect(onShown).toHaveBeenCalledOnce();
    expect(trackPrompt).toHaveBeenCalledExactlyOnceWith('shown');
  });

  it('sizes the grid and reports set', () => {
    const onDone = vi.fn();
    render(<DrawerSizeAsk onShown={vi.fn()} onDone={onDone} />);

    fireEvent.change(screen.getByLabelText(/width/i), { target: { value: '330' } });
    fireEvent.change(screen.getByLabelText(/depth/i), { target: { value: '500' } });
    fireEvent.click(screen.getByRole('button', { name: 'Set size' }));

    expect(useLayoutStore.getState().layout.drawer).toMatchObject({ width: 7, depth: 11 });
    expect(trackPrompt).toHaveBeenLastCalledWith('set');
    expect(onDone).toHaveBeenCalledOnce();
  });

  it('sets the drawer height from the measured height', () => {
    render(<DrawerSizeAsk onShown={vi.fn()} onDone={vi.fn()} />);

    fireEvent.change(screen.getByLabelText(/width/i), { target: { value: '330' } });
    fireEvent.change(screen.getByLabelText(/depth/i), { target: { value: '500' } });
    fireEvent.change(screen.getByLabelText(/height/i), { target: { value: '70' } });
    fireEvent.click(screen.getByRole('button', { name: 'Set size' }));

    expect(useLayoutStore.getState().layout.drawer).toMatchObject({
      height: 10,
      measuredMm: { width: 330, depth: 500, height: 70 },
    });
  });

  it('reports skipped', () => {
    const onDone = vi.fn();
    render(<DrawerSizeAsk onShown={vi.fn()} onDone={onDone} />);

    fireEvent.click(screen.getByRole('button', { name: 'Skip' }));

    expect(trackPrompt).toHaveBeenLastCalledWith('skipped');
    expect(onDone).toHaveBeenCalledOnce();
  });
});
