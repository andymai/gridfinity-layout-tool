import { describe, it, expect, beforeEach, vi } from 'vitest';
import { act, render, screen, fireEvent, within } from '@testing-library/react';
import { DesignerSearchBar } from './DesignerSearchBar';
import { useDesignerStore } from '@/features/bin-designer/store';
import { shownOffSettings } from '@/features/bin-designer/search/controlAvailability';
import { jumpToDesignerControl } from '@/features/bin-designer/settingsManifest';

vi.mock('@/features/bin-designer/settingsManifest', async (importOriginal) => {
  const actual = await importOriginal<Record<string, unknown>>();
  return { ...actual, jumpToDesignerControl: vi.fn() };
});

describe('DesignerSearchBar', () => {
  beforeEach(() => {
    useDesignerStore.setState(useDesignerStore.getInitialState());
    vi.mocked(jumpToDesignerControl).mockClear();
  });

  const open = () => {
    render(<DesignerSearchBar splitOptionsShown={false} />);
    const input = screen.getByRole('combobox');
    fireEvent.focus(input);
    return input;
  };

  it('lists controls for browsing when focused with an empty query', () => {
    open();
    const listbox = screen.getByRole('listbox');
    expect(within(listbox).getAllByRole('option').length).toBeGreaterThan(1);
    expect(within(listbox).getByText('Bin dimensions')).toBeInTheDocument();
  });

  it('keeps the list out of the Tab order', () => {
    open();
    expect(screen.getByRole('listbox')).toHaveAttribute('tabindex', '-1');
  });

  it('leaves the focus in the field at a press on the list, a header or a row', () => {
    open();
    const listbox = screen.getByRole('listbox');
    const header = within(listbox).getAllByRole('presentation')[0];
    const row = within(listbox).getAllByRole('option')[0];
    if (!header || !row) throw new Error('the list has no header or no row');
    for (const target of [listbox, header, row]) {
      expect(fireEvent.mouseDown(target)).toBe(false);
    }
  });

  it('filters the list as the user types', () => {
    const input = open();
    fireEvent.change(input, { target: { value: 'scoop' } });
    const listbox = screen.getByRole('listbox');
    // The matched span splits the label across nodes, so match by option name.
    expect(within(listbox).getByRole('option', { name: /finger scoop/i })).toBeInTheDocument();
    expect(within(listbox).queryByText('Bin dimensions')).not.toBeInTheDocument();
  });

  it('jumps to the control and clears the query when a result is chosen', () => {
    const input = open();
    fireEvent.change(input, { target: { value: 'scoop' } });
    fireEvent.click(screen.getByRole('option', { name: /finger scoop/i }));
    expect(jumpToDesignerControl).toHaveBeenCalledWith('bd-scoop', undefined);
    expect((input as HTMLInputElement).value).toBe('');
  });

  it('lands "scan" on the scan button inside Interior', () => {
    const input = open();
    fireEvent.change(input, { target: { value: 'scan' } });
    fireEvent.click(screen.getByRole('option', { name: /scan a tool/i }));
    expect(jumpToDesignerControl).toHaveBeenCalledWith('bd-interior', 'bd-scan-tool');
  });

  it('tells the Help search which settings are off, for as long as it shows', () => {
    const { unmount } = render(<DesignerSearchBar splitOptionsShown={false} />);
    const reasonOf = (id: string): string | undefined => shownOffSettings()(id)?.reason;
    expect(reasonOf('opt-lid-attachment')).toBe('Turn on Lid first');
    expect(reasonOf('opt-split-to-fit-bed')).toBe('This bin prints in one piece');
    act(() =>
      useDesignerStore.setState(({ params }) => ({
        params: { ...params, lid: { ...params.lid, enabled: true } },
      }))
    );
    expect(reasonOf('opt-lid-attachment')).toBeUndefined();
    unmount();
    expect(reasonOf('opt-split-to-fit-bed')).toBeUndefined();
  });
});
