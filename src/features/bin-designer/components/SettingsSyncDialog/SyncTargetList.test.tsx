// @vitest-environment jsdom
import { useState } from 'react';
import { describe, expect, it } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { designId } from '@/core/types';
import { DEFAULT_BIN_PARAMS } from '@/features/bin-designer/constants/defaults';
import type { SavedDesign } from '@/features/bin-designer/types';
import type { SyncResult } from '@/features/bin-designer/utils/settingsSync';
import { SyncTargetList } from './SyncTargetList';
import type { SyncBin } from './useSyncBins';

const saved = (id: string, wallThickness?: number): SavedDesign => ({
  id: designId(id),
  name: id,
  params: DEFAULT_BIN_PARAMS,
  thumbnail: null,
  createdAt: '',
  updatedAt: '',
  exportFileNameConfig: null,
  ...(wallThickness !== undefined && { overrides: { dimensions: { wallThickness } } }),
});
const bin = (id: string, parent?: string, wallThickness?: number): SyncBin => ({
  id,
  name: id,
  params: DEFAULT_BIN_PARAMS,
  saved: saved(id, wallThickness),
  ...(parent !== undefined && { parent: { id: parent, name: parent } }),
});
const RESULT: SyncResult = {
  params: { ...DEFAULT_BIN_PARAMS, wallThickness: 1.6 },
  changed: ['wallThickness'],
  unchanged: [],
  skipped: [{ setting: 'magnets', reason: 'Flat base' }],
};

function Harness({
  bins,
  sourceId = 'Source',
}: {
  readonly bins: readonly SyncBin[];
  readonly sourceId?: string;
}) {
  const [selected, setSelected] = useState<ReadonlySet<string>>(() => new Set());
  return (
    <SyncTargetList
      bins={bins}
      sourceId={sourceId}
      selected={selected}
      targetIds={selected}
      results={new Map([...selected].map((id) => [id, RESULT]))}
      onChange={setSelected}
    />
  );
}
const names = (): (string | null)[] =>
  screen.getAllByRole('checkbox').map((row) => row.getAttribute('aria-label'));

describe('SyncTargetList', () => {
  it('keeps the search while it filters, also when the list gets short', () => {
    const bins = Array.from({ length: 9 }, (_, index) => bin(`Bin ${index}`));
    const { rerender } = render(<Harness bins={bins} />);
    fireEvent.change(screen.getByRole('textbox', { name: 'Search designs' }), {
      target: { value: 'Bin 3' },
    });
    expect(names()).toEqual(['Bin 3']);
    rerender(<Harness bins={bins} sourceId="Bin 3" />);
    expect(screen.queryAllByRole('checkbox')).toEqual([]);
    fireEvent.change(screen.getByRole('textbox', { name: 'Search designs' }), {
      target: { value: '' },
    });
    expect(names()).toHaveLength(8);
    expect(screen.queryByRole('textbox', { name: 'Search designs' })).toBeNull();
  });

  it('leaves out the source, and puts a variant under its parent', () => {
    render(<Harness bins={[bin('Variant', 'Tray'), bin('Cups'), bin('Source'), bin('Tray')]} />);
    expect(names()).toEqual(['Cups', 'Tray']);
    const rows = screen.getAllByRole('listitem').map((row) => row.textContent);
    expect(rows[1]).toContain('Tray');
    expect(rows[2]).toContain('Follows Tray');
  });

  it('names what a design cannot take once the design is ticked', () => {
    render(<Harness bins={[bin('Cups')]} />);
    expect(screen.queryByText(/^Skips/)).toBeNull();
    fireEvent.click(screen.getByRole('checkbox', { name: 'Cups' }));
    expect(screen.getByRole('checkbox', { name: 'Cups' })).toHaveAccessibleDescription(
      /1 setting changes.*Skips Magnet holes: Flat base/
    );
  });

  it('selects every design that can change, then clears them', () => {
    render(<Harness bins={[bin('Cups'), bin('Tray'), bin('Variant', 'Tray')]} />);
    fireEvent.click(screen.getByRole('button', { name: 'Select all' }));
    for (const row of screen.getAllByRole('checkbox')) expect(row).toBeChecked();
    expect(screen.getByText(/Changes with Tray$/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Clear' }));
    for (const row of screen.getAllByRole('checkbox')) expect(row).not.toBeChecked();
  });

  it('says that a variant follows its parent when its own value keeps the copied setting', () => {
    render(<Harness bins={[bin('Tray'), bin('Variant', 'Tray', 2)]} />);
    fireEvent.click(screen.getByRole('checkbox', { name: 'Tray' }));
    expect(screen.queryByText(/Changes with Tray$/)).toBeNull();
    expect(screen.getByText(/Follows Tray$/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Add parent' })).toBeNull();
  });

  it('selects only the designs that the search shows', () => {
    const cups = Array.from({ length: 9 }, (_, i) => bin(`Cup ${i}`));
    render(<Harness bins={[...cups, bin('Tray')]} />);
    fireEvent.change(screen.getByPlaceholderText('Search designs...'), {
      target: { value: 'tray' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Select all' }));
    fireEvent.change(screen.getByPlaceholderText('Search designs...'), { target: { value: '' } });
    expect(screen.getByRole('checkbox', { name: 'Tray' })).toBeChecked();
    expect(screen.getByRole('checkbox', { name: 'Cup 0' })).not.toBeChecked();
  });
});
