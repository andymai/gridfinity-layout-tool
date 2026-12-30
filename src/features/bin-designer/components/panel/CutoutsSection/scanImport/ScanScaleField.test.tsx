import { useSettingsStore } from '@/core/store';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { setMeasureUnit } from '@/shared/hooks/useMeasureUnit';
import { resetAllStores } from '@/test/testUtils';
import { ScanScaleField } from './ScanScaleField';
import { scaleTargetMm } from './scanIngest';
import type { ParsedScan } from './scanIngest';

// The echo mock fills only placeholders in the key, so it would drop the size.
vi.mock('@/i18n', () => ({
  useTranslation:
    () =>
    (key: string, params?: Record<string, unknown>): string =>
      params ? `${key} ${Object.values(params).join('x')}` : key,
}));

const parsed = {
  specs: [],
  sized: { width: 100, depth: 50, longest: 100 },
  sizedByLongest: false,
} as unknown as ParsedScan;

describe('ScanScaleField', () => {
  beforeEach(() => {
    resetAllStores();
    URL.createObjectURL = vi.fn(() => 'blob:preview');
    URL.revokeObjectURL = vi.fn();
  });

  it('shows the size a typed measurement gives and reports each edit', () => {
    const onChange = vi.fn();
    const { rerender } = render(
      <ScanScaleField svg="<svg/>" parsed={parsed} targetText="200" onChange={onChange} />
    );
    // 200mm along a 100px longest side doubles the 100 × 50 outline.
    expect(
      screen.getByText('binDesigner.cutouts.scanImport.resultSize 200x100xunits.symbol.mm')
    ).toBeInTheDocument();
    rerender(<ScanScaleField svg="<svg/>" parsed={parsed} targetText="75" onChange={onChange} />);
    expect(
      screen.getByText('binDesigner.cutouts.scanImport.resultSize 75x37.5xunits.symbol.mm')
    ).toBeInTheDocument();

    fireEvent.change(
      screen.getByLabelText('binDesigner.cutouts.scanImport.scaleLabel units.symbol.mm'),
      { target: { value: '150' } }
    );
    expect(onChange).toHaveBeenCalledWith('150');
  });

  it.each([
    [false, 'binDesigner.cutouts.scanImport.scaleLabel units.symbol.in'],
    [true, 'binDesigner.cutouts.scanImport.scaleLabelLongest units.symbol.in'],
  ])('takes the measurement in the unit and hands on mm (longest: %s)', (sizedByLongest, label) => {
    setMeasureUnit('in');
    const onChange = vi.fn<(text: string) => void>();
    const scan = { ...parsed, sizedByLongest };
    render(<ScanScaleField svg="<svg/>" parsed={scan} targetText="" onChange={onChange} />);
    fireEvent.change(screen.getByLabelText(label), { target: { value: '6,5' } });
    expect(scaleTargetMm(onChange.mock.lastCall?.[0] ?? '')).toBeCloseTo(165.1, 9);
    expect(screen.getByLabelText(label)).toHaveValue('6,5');
  });

  it('refuses a text that only starts with a number', () => {
    const onChange = vi.fn<(text: string) => void>();
    render(<ScanScaleField svg="<svg/>" parsed={parsed} targetText="" onChange={onChange} />);
    fireEvent.change(screen.getByRole('textbox'), { target: { value: '12abc' } });
    expect(scaleTargetMm(onChange.mock.lastCall?.[0] ?? '')).toBeNull();
    expect(screen.getByRole('textbox')).toHaveAttribute('aria-invalid', 'true');
  });

  it('reads the size in the unit the user measures in, with the millimetres on hover', () => {
    useSettingsStore.getState().updateSetting('measureUnit', 'cm');
    try {
      render(<ScanScaleField svg="<svg/>" parsed={parsed} targetText="200" onChange={vi.fn()} />);
      const size = screen.getByText(
        'binDesigner.cutouts.scanImport.resultSize 20x10xunits.symbol.cm'
      );
      expect(size).toHaveAttribute('title', '200 × 100 units.symbol.mm');
    } finally {
      useSettingsStore.getState().updateSetting('measureUnit', 'mm');
    }
  });

  it('reads only a positive number as a size', () => {
    expect(scaleTargetMm('42.5')).toBe(42.5);
    expect(scaleTargetMm('0')).toBeNull();
    expect(scaleTargetMm('')).toBeNull();
  });
});
