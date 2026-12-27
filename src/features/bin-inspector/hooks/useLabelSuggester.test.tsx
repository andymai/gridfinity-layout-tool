import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, renderHook, screen, waitFor, within } from '@testing-library/react';
import { binId, gridUnits } from '@/core/types';
import { createTestBin } from '@/test/testUtils';

const file = vi.hoisted(() => ({ missing: false, reads: 0 }));

describe('useLabelSuggester', () => {
  beforeEach(() => {
    file.missing = false;
    file.reads = 0;
    // The suggester stays loaded for the rest of the module's life.
    vi.resetModules();
    vi.doMock('@/features/bin-inspector/labelSuggest', async (importOriginal) => {
      file.reads++;
      if (file.missing) throw new Error('Failed to fetch dynamically imported module');
      return importOriginal();
    });
  });

  it('takes a label before the file is there, then suggests in the open field', async () => {
    const { BinLabelField } =
      await import('@/features/bin-inspector/components/Inspector/BinLabelField');
    const target = createTestBin({ id: binId('t'), x: gridUnits(2), label: '' });
    const bins = [
      target,
      createTestBin({ id: binId('a'), x: gridUnits(0), label: 'M3 screws' }),
      createTestBin({ id: binId('b'), x: gridUnits(1), label: 'M4 screws' }),
    ];
    const onChange = vi.fn();
    render(<BinLabelField bin={target} bins={bins} onChange={onChange} variant="desktop" />);
    const input = screen.getByRole('combobox', { name: 'Bin label' });

    fireEvent.focus(input);
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
    fireEvent.change(input, { target: { value: 'S' } });
    expect(onChange).toHaveBeenCalledWith('S');

    expect(within(await screen.findByRole('listbox')).getByText('M5 screws')).toBeInTheDocument();
  });

  it('is there at once for the next field', async () => {
    const { useLabelSuggester } = await import('./useLabelSuggester');
    const first = renderHook(() => useLabelSuggester());
    expect(first.result.current).toBeNull();
    await waitFor(() => expect(first.result.current).not.toBeNull());

    expect(renderHook(() => useLabelSuggester()).result.current).not.toBeNull();
    expect(file.reads).toBe(1);
  });

  it('tries again when the connection is back', async () => {
    file.missing = true;
    const { useLabelSuggester } = await import('./useLabelSuggester');
    const { result } = renderHook(() => useLabelSuggester());
    await waitFor(() => expect(file.reads).toBe(1));

    file.missing = false;
    await waitFor(() => {
      window.dispatchEvent(new Event('online'));
      expect(result.current).not.toBeNull();
    });
  });
});
