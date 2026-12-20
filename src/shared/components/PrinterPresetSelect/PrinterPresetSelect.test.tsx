import { describe, it, expect, vi, beforeEach } from 'vitest';
import { act, render, screen, fireEvent } from '@testing-library/react';
import { PRINTER_BED_PRESETS } from '@/shared/printSettings';
import type { PrinterBedPreset } from '@/shared/printSettings';
import { PrinterPresetSelect } from './PrinterPresetSelect';

const trackEvent = vi.fn();
vi.mock('@/shared/analytics/posthog', () => ({
  trackEvent: (...args: unknown[]) => trackEvent(...args),
}));

function sizeKey(preset: PrinterBedPreset): string {
  return `${preset.widthMm}x${preset.depthMm}`;
}

function presetsBySize(): Map<string, PrinterBedPreset[]> {
  const bySize = new Map<string, PrinterBedPreset[]>();
  for (const preset of PRINTER_BED_PRESETS) {
    bySize.set(sizeKey(preset), [...(bySize.get(sizeKey(preset)) ?? []), preset]);
  }
  return bySize;
}

function requirePreset(predicate: (preset: PrinterBedPreset) => boolean): PrinterBedPreset {
  const preset = PRINTER_BED_PRESETS.find(predicate);
  if (!preset) throw new Error('preset table has no entry for this test');
  return preset;
}

const uniqueSquare = requirePreset(
  (p) => p.widthMm === p.depthMm && presetsBySize().get(sizeKey(p))?.length === 1
);
const rectangular = requirePreset((p) => p.widthMm !== p.depthMm);
const shared = requirePreset((p) => (presetsBySize().get(sizeKey(p))?.length ?? 0) > 1);

const nameOf = (preset: PrinterBedPreset): string => `${preset.brand} ${preset.model}`;
const hintOf = (preset: PrinterBedPreset): string => `${preset.widthMm} × ${preset.depthMm}`;

function field(): HTMLInputElement {
  return screen.getByRole<HTMLInputElement>('combobox');
}

function choose(preset: PrinterBedPreset): void {
  fireEvent.focus(field());
  fireEvent.click(screen.getByRole('option', { name: `${nameOf(preset)}${hintOf(preset)}` }));
  fireEvent.blur(field());
}

describe('PrinterPresetSelect', () => {
  beforeEach(() => {
    trackEvent.mockClear();
    localStorage.clear();
  });

  it('sends only the width for a square printer', () => {
    const onChange = vi.fn();
    render(<PrinterPresetSelect width={999} depth={999} onChange={onChange} surface="sidebar" />);
    choose(uniqueSquare);
    expect(onChange).toHaveBeenCalledWith(uniqueSquare.widthMm, undefined);
  });

  it('sends width and depth for a rectangular printer', () => {
    const onChange = vi.fn();
    render(<PrinterPresetSelect width={999} depth={999} onChange={onChange} surface="sidebar" />);
    choose(rectangular);
    expect(onChange).toHaveBeenCalledWith(rectangular.widthMm, rectangular.depthMm);
  });

  it('picks the highlighted printer with the arrow key and Enter', () => {
    const onChange = vi.fn();
    render(<PrinterPresetSelect width={999} depth={999} onChange={onChange} surface="sidebar" />);
    fireEvent.focus(field());
    fireEvent.change(field(), { target: { value: 'x2d' } });
    fireEvent.keyDown(field(), { key: 'ArrowDown' });
    fireEvent.keyDown(field(), { key: 'Enter' });
    expect(onChange).toHaveBeenCalledWith(256, undefined);
    expect(trackEvent).toHaveBeenCalledWith('printer_preset_selected', {
      printer: 'bambu-x2d',
      surface: 'sidebar',
    });
  });

  it('shows the placeholder when no printer has the bed size', () => {
    render(<PrinterPresetSelect width={999} depth={999} onChange={vi.fn()} surface="sidebar" />);
    expect(field()).toHaveValue('');
    expect(field()).toHaveAttribute('placeholder', 'Choose your printer');
  });

  it('names the printer when only one has the bed size', () => {
    render(
      <PrinterPresetSelect
        width={uniqueSquare.widthMm}
        depth={uniqueSquare.depthMm}
        onChange={vi.fn()}
        surface="sidebar"
      />
    );
    expect(field()).toHaveValue(nameOf(uniqueSquare));
  });

  it('keeps the placeholder for a shared bed size until a printer is picked', () => {
    const { rerender } = render(
      <PrinterPresetSelect
        width={shared.widthMm}
        depth={shared.depthMm}
        onChange={vi.fn()}
        surface="baseplate"
      />
    );
    expect(field()).toHaveValue('');

    choose(shared);
    rerender(
      <PrinterPresetSelect
        width={shared.widthMm}
        depth={shared.depthMm}
        onChange={vi.fn()}
        surface="baseplate"
      />
    );
    expect(field()).toHaveValue(nameOf(shared));
  });

  it('keeps the picked printer for a shared bed size when the field mounts again', () => {
    const sharedField = (
      <PrinterPresetSelect
        width={shared.widthMm}
        depth={shared.depthMm}
        onChange={vi.fn()}
        surface="sidebar"
      />
    );
    const first = render(sharedField);
    choose(shared);
    first.unmount();

    render(sharedField);
    expect(field()).toHaveValue(nameOf(shared));
  });

  it('shows a pick in every field on the page, as in Settings while the sidebar is open', () => {
    render(
      <>
        <PrinterPresetSelect
          id="sidebar"
          width={shared.widthMm}
          depth={shared.depthMm}
          onChange={vi.fn()}
          surface="sidebar"
        />
        <PrinterPresetSelect
          id="defaults"
          width={shared.widthMm}
          depth={shared.depthMm}
          onChange={vi.fn()}
          surface="defaults"
        />
      </>
    );
    const [sidebar, defaults] = screen.getAllByRole<HTMLInputElement>('combobox');
    if (!sidebar || !defaults) throw new Error('two fields expected');

    fireEvent.focus(defaults);
    fireEvent.click(screen.getByRole('option', { name: `${nameOf(shared)}${hintOf(shared)}` }));
    fireEvent.blur(defaults);

    expect(sidebar).toHaveValue(nameOf(shared));
    expect(defaults).toHaveValue(nameOf(shared));
  });

  it('shows a pick from another tab', () => {
    render(
      <PrinterPresetSelect
        width={shared.widthMm}
        depth={shared.depthMm}
        onChange={vi.fn()}
        surface="sidebar"
      />
    );
    expect(field()).toHaveValue('');

    act(() => {
      localStorage.setItem('gridfinity-printer-v1', shared.id);
      window.dispatchEvent(new StorageEvent('storage', { key: 'gridfinity-printer-v1' }));
    });
    expect(field()).toHaveValue(nameOf(shared));
  });

  it('keeps the pick in the open field when the browser refuses to store it', () => {
    const setItem = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('quota', 'QuotaExceededError');
    });
    try {
      render(
        <PrinterPresetSelect
          width={shared.widthMm}
          depth={shared.depthMm}
          onChange={vi.fn()}
          surface="sidebar"
        />
      );
      choose(shared);
      expect(field()).toHaveValue(nameOf(shared));
    } finally {
      setItem.mockRestore();
    }
  });

  it('drops the picked printer once the bed size no longer matches it', () => {
    const { rerender } = render(
      <PrinterPresetSelect
        width={shared.widthMm}
        depth={shared.depthMm}
        onChange={vi.fn()}
        surface="baseplate"
      />
    );
    choose(shared);
    rerender(
      <PrinterPresetSelect width={999} depth={999} onChange={vi.fn()} surface="baseplate" />
    );
    expect(field()).toHaveValue('');
  });

  it('names the brand and the model in each option', () => {
    const p1s = requirePreset((p) => p.id === 'bambu-p1s');
    render(
      <PrinterPresetSelect
        width={p1s.widthMm}
        depth={p1s.depthMm}
        onChange={vi.fn()}
        surface="baseplate"
      />
    );
    fireEvent.focus(field());
    const labels = screen
      .getAllByRole('option')
      .map((option) => option.firstElementChild?.textContent ?? '');
    expect(labels).toHaveLength(PRINTER_BED_PRESETS.length);
    expect(labels).toContain('Bambu Lab P1S');
    PRINTER_BED_PRESETS.forEach((preset, index) => {
      expect(labels[index]).toBe(nameOf(preset));
      expect(labels[index]?.startsWith(`${preset.brand} `)).toBe(true);
    });

    choose(p1s);
    expect(field()).toHaveValue('Bambu Lab P1S');
  });

  it('shows the bed size of each printer next to its name', () => {
    render(<PrinterPresetSelect width={999} depth={999} onChange={vi.fn()} surface="baseplate" />);
    fireEvent.focus(field());
    const hints = screen
      .getAllByRole('option')
      .map((option) => option.lastElementChild?.textContent ?? '');
    expect(hints).toEqual(PRINTER_BED_PRESETS.map(hintOf));
  });

  it('narrows the list to the printers that match the typed text', () => {
    render(<PrinterPresetSelect width={999} depth={999} onChange={vi.fn()} surface="baseplate" />);
    fireEvent.focus(field());
    fireEvent.change(field(), { target: { value: 'x2d' } });
    const options = screen.getAllByRole('option');
    expect(options).toHaveLength(1);
    expect(options[0]?.firstElementChild?.textContent).toBe('Bambu Lab X2D');
  });

  it('keeps the bed size and the shown printer when the reader leaves without a pick', () => {
    const onChange = vi.fn();
    render(
      <PrinterPresetSelect
        width={uniqueSquare.widthMm}
        depth={uniqueSquare.depthMm}
        onChange={onChange}
        surface="baseplate"
      />
    );
    fireEvent.focus(field());
    fireEvent.change(field(), { target: { value: 'snap' } });
    fireEvent.keyDown(field(), { key: 'Escape' });
    fireEvent.blur(field());
    expect(onChange).not.toHaveBeenCalled();
    expect(trackEvent).not.toHaveBeenCalled();
    expect(field()).toHaveValue(nameOf(uniqueSquare));
  });

  it('passes its id to the field, so a label can name it', () => {
    render(
      <>
        <label htmlFor="printerPreset">Printer</label>
        <PrinterPresetSelect
          id="printerPreset"
          width={999}
          depth={999}
          onChange={vi.fn()}
          surface="sidebar"
        />
      </>
    );
    expect(screen.getByLabelText('Printer')).toBe(field());
  });

  it('records which printer was picked and where', () => {
    render(<PrinterPresetSelect width={999} depth={999} onChange={vi.fn()} surface="baseplate" />);
    choose(rectangular);
    expect(trackEvent).toHaveBeenCalledWith('printer_preset_selected', {
      printer: rectangular.id,
      surface: 'baseplate',
    });
  });
});
