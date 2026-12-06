import { beforeEach, describe, expect, it } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import { DEFAULT_BIN_PARAMS, DEFAULT_UI_STATE } from '@/features/bin-designer/constants/defaults';
import { useDesignerStore } from '@/features/bin-designer/store';
import type { Cutout } from '@/features/bin-designer/types';
import type { ParsedCutoutSpec } from '../svgImport/types';
import { defaultArrayConfig } from '@/shared/utils/cutoutArray';
import { ScanLandingPreview } from './ScanLandingPreview';

function spec(partial: Partial<ParsedCutoutSpec> = {}): ParsedCutoutSpec {
  return {
    shape: 'rectangle',
    x: 0,
    y: 0,
    width: 10,
    depth: 10,
    cornerRadius: 0,
    rotation: 0,
    ...partial,
  };
}

function bin(width: number, depth: number, cutouts: Cutout[] = []): void {
  useDesignerStore.setState({
    params: { ...DEFAULT_BIN_PARAMS, width, depth, cutouts },
    ui: { ...DEFAULT_UI_STATE },
  });
}

const drawing = (): HTMLElement =>
  screen.getByRole('img', { name: 'The outlines on the floor of the bin' });
const shapes = (kind: 'new' | 'old'): Element[] => [
  ...drawing().querySelectorAll(`[data-cutout="${kind}"]`),
];
const binLine = (): HTMLElement | null => document.querySelector('[data-bin]');

describe('ScanLandingPreview', () => {
  beforeEach(() => bin(2, 2));

  it('says that the bin grows, with the size it has and the size it gets', () => {
    render(<ScanLandingPreview specs={[spec({ width: 190, depth: 59 })]} />);
    expect(binLine()).toHaveAttribute('data-bin', 'grows');
    expect(binLine()).toHaveTextContent('The bin grows from 2 × 2 to 5 × 2 to fit.');
    // The store is untouched: the preview only plans.
    expect(useDesignerStore.getState().params.width).toBe(2);
    expect(useDesignerStore.getState().params.cutouts).toHaveLength(0);
  });

  it('says that the scan fits a bin that is large enough', () => {
    bin(5, 2);
    render(<ScanLandingPreview specs={[spec({ width: 190, depth: 59 })]} />);
    expect(binLine()).toHaveAttribute('data-bin', 'fits');
    expect(binLine()).toHaveTextContent('Fits your 5 × 2 bin.');
  });

  it('warns when no bin size can hold the scan', () => {
    render(<ScanLandingPreview specs={[spec({ width: 5000, depth: 20 })]} />);
    expect(binLine()).toHaveAttribute('data-bin', 'crowded');
    expect(binLine()).toHaveTextContent("The bin can't grow far enough to fit these.");
  });

  it('gives the size of a lone tool, long side first, with no number', () => {
    render(<ScanLandingPreview specs={[spec({ width: 59, depth: 190 })]} />);
    const rows = within(screen.getByRole('list')).getAllByRole('listitem');
    expect(rows).toHaveLength(1);
    expect(rows[0]).toHaveTextContent('≈ 190 × 59 mm');
    expect(drawing().querySelector('text')).toBeNull();
    expect(shapes('new')).toHaveLength(1);
  });

  it('numbers several tools the same way in the drawing and in the list', () => {
    bin(4, 4);
    render(
      <ScanLandingPreview
        specs={[spec({ width: 80, depth: 20 }), spec({ x: 100, width: 40, depth: 30 })]}
      />
    );
    const rows = within(screen.getByRole('list')).getAllByRole('listitem');
    expect(rows.map((row) => row.textContent)).toEqual(['1≈ 80 × 20 mm', '2≈ 40 × 30 mm']);
    expect([...drawing().querySelectorAll('text')].map((label) => label.textContent)).toEqual([
      '1',
      '2',
    ]);
    expect(shapes('new')).toHaveLength(2);
  });

  it('draws the cutouts that the bin has already, apart from the new ones', () => {
    bin(4, 4, [
      { id: 'old', shape: 'rectangle', x: 5, y: 5, width: 30, depth: 20, rotation: 0 } as Cutout,
      {
        id: 'hidden',
        shape: 'rectangle',
        x: 50,
        y: 5,
        width: 30,
        depth: 20,
        rotation: 0,
        hidden: true,
      } as Cutout,
    ]);
    render(<ScanLandingPreview specs={[spec({ width: 60, depth: 20 })]} />);
    expect(shapes('old')).toHaveLength(1);
    expect(shapes('new')).toHaveLength(1);
  });

  it('grows the bin for a scan that the old cutouts leave no room for', () => {
    bin(2, 2, [
      { id: 'old', shape: 'rectangle', x: 4, y: 4, width: 70, depth: 70, rotation: 0 } as Cutout,
    ]);
    render(<ScanLandingPreview specs={[spec({ width: 60, depth: 30 })]} />);
    expect(binLine()).toHaveAttribute('data-bin', 'grows');
    expect(binLine()).toHaveTextContent('The bin grows from 2 × 2 to 2 × 3 to fit.');
  });

  it('draws each copy of a repeated cutout that the bin has already', () => {
    bin(4, 4, [
      {
        id: 'row',
        shape: 'rectangle',
        x: 5,
        y: 5,
        width: 10,
        depth: 10,
        rotation: 0,
        cornerRadius: 0,
        array: { ...defaultArrayConfig(10, 10), mode: 'grid', cols: 3, rows: 1 },
      } as Cutout,
    ]);
    render(<ScanLandingPreview specs={[spec({ width: 60, depth: 20 })]} />);
    expect(shapes('old')).toHaveLength(3);
  });

  it('draws a custom footprint as the floor it has, not as a full rectangle', () => {
    useDesignerStore.setState({
      params: {
        ...DEFAULT_BIN_PARAMS,
        width: 2,
        depth: 2,
        cutouts: [],
        cellMask: { cols: 2, rows: 2, cells: [1, 1, 1, 0] },
      },
      ui: { ...DEFAULT_UI_STATE },
    });
    render(<ScanLandingPreview specs={[spec({ width: 20, depth: 10 })]} />);
    expect(drawing().querySelector('[data-floor="custom"]')).not.toBeNull();
    expect(drawing().querySelector('rect')).toBeNull();
  });

  it('draws the whole floor, and more when the scan hangs past it', () => {
    const { unmount } = render(<ScanLandingPreview specs={[spec({ width: 60, depth: 20 })]} />);
    const fits = (drawing().getAttribute('viewBox') ?? '').split(' ').map(Number);
    const floor = drawing().querySelector('rect');
    expect(fits[2]).toBeGreaterThan(Number(floor?.getAttribute('width')));
    expect(fits[3]).toBeGreaterThan(Number(floor?.getAttribute('height')));
    unmount();

    render(<ScanLandingPreview specs={[spec({ width: 5000, depth: 20 })]} />);
    const past = (drawing().getAttribute('viewBox') ?? '').split(' ').map(Number);
    expect(past[2]).toBeGreaterThan(5000);
  });
});
