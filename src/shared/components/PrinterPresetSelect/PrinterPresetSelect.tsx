import { useMemo, useState, useSyncExternalStore } from 'react';
import { Combobox } from '@/design-system';
import type { ComboboxOption } from '@/design-system';
import { useTranslation } from '@/i18n';
import { trackEvent } from '@/shared/analytics/posthog';
import {
  PRINTER_BED_PRESETS,
  filterPrinterPresets,
  findPrinterBedPreset,
} from '@/shared/printSettings';
import type { PrinterBedPreset } from '@/shared/printSettings';

export type PrinterPresetSurface = 'baseplate' | 'sidebar' | 'defaults' | 'mobile';

export interface PrinterPresetSelectProps {
  /** Print bed width in mm */
  width: number;
  /** Effective print bed depth in mm (pass the stored depth ?? width) */
  depth: number;
  /** Same contract as PrintBedInput: depth is undefined for a square bed */
  onChange: (width: number, depth?: number) => void;
  id?: string;
  variant?: 'compact' | 'mobile';
  /** Where the picker sits, recorded with the selection event. */
  surface: PrinterPresetSurface;
}

const PICKED_PRINTER_KEY = 'gridfinity-printer-v1';

function readPickedPrinter(): string | null {
  try {
    return localStorage.getItem(PICKED_PRINTER_KEY);
  } catch {
    return null;
  }
}

const pickListeners = new Set<() => void>();

/** False when the browser refuses the write, as in private mode or with a full quota. */
function storePickedPrinter(presetId: string): boolean {
  try {
    localStorage.setItem(PICKED_PRINTER_KEY, presetId);
  } catch {
    return false;
  }
  pickListeners.forEach((listener) => listener());
  return true;
}

// A `storage` event reaches only the other tabs, so a pick in this tab notifies the listeners itself.
function subscribePickedPrinter(listener: () => void): () => void {
  const onStorage = (event: StorageEvent) => {
    if (event.key === PICKED_PRINTER_KEY || event.key === null) listener();
  };
  pickListeners.add(listener);
  window.addEventListener('storage', onStorage);
  return () => {
    pickListeners.delete(listener);
    window.removeEventListener('storage', onStorage);
  };
}

function presetName(preset: PrinterBedPreset): string {
  return `${preset.brand} ${preset.model}`;
}

export function PrinterPresetSelect({
  width,
  depth,
  onChange,
  id,
  variant = 'compact',
  surface,
}: PrinterPresetSelectProps) {
  const t = useTranslation();
  const storedId = useSyncExternalStore(subscribePickedPrinter, readPickedPrinter, () => null);
  const [unstoredId, setUnstoredId] = useState<string | null>(null);
  const pickedId = unstoredId ?? storedId;
  const [query, setQuery] = useState<string | null>(null);

  // Several printers share a bed size (256 × 256 is most of Bambu Lab's line),
  // so a size alone names a printer only when exactly one preset has it.
  const matches = PRINTER_BED_PRESETS.filter(
    (preset) => preset.widthMm === width && preset.depthMm === depth
  );
  const shownPreset =
    matches.find((preset) => preset.id === pickedId) ??
    (matches.length === 1 ? matches[0] : undefined);
  const shown = shownPreset ? presetName(shownPreset) : '';

  const options = useMemo<ComboboxOption[]>(
    () =>
      filterPrinterPresets(query ?? '', PRINTER_BED_PRESETS).map((preset) => ({
        value: preset.id,
        label: presetName(preset),
        hint: `${preset.widthMm} × ${preset.depthMm}`,
      })),
    [query]
  );

  const handlePick = (presetId: string) => {
    setQuery(null);
    const preset = findPrinterBedPreset(presetId);
    if (!preset) return;
    setUnstoredId(storePickedPrinter(preset.id) ? null : preset.id);
    onChange(preset.widthMm, preset.depthMm === preset.widthMm ? undefined : preset.depthMm);
    trackEvent('printer_preset_selected', { printer: preset.id, surface });
  };

  return (
    <div
      className="w-full"
      onFocus={(e) => {
        if (e.target instanceof HTMLInputElement) e.target.select();
      }}
      onBlur={() => setQuery(null)}
    >
      <Combobox
        id={id}
        value={query ?? shown}
        onChange={setQuery}
        onCommit={handlePick}
        options={options}
        placeholder={t('printBedInput.printerPlaceholder')}
        size={variant === 'compact' ? 'sm' : 'md'}
        className={variant === 'compact' ? 'text-xs' : undefined}
        enableInlineGhost={false}
        openOnFocus
      />
    </div>
  );
}
