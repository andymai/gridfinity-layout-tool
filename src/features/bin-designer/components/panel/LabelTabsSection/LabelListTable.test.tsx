import { describe, it, expect, beforeEach } from 'vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { useDesignerStore } from '@/features/bin-designer/store/designer';
import {
  INITIAL_LABEL_LIST_PREVIEW_STATE,
  recordLabelListReport,
  useLabelListPreviewStore,
} from '@/features/bin-designer/store/labelListPreview';
import { resetAllStores } from '@/test/testUtils';
import { LabelListTable } from '@/features/bin-designer/components/panel/LabelTabsSection/LabelListTable';
import { LabelListFold } from '@/features/bin-designer/components/panel/LabelTabsSection/LabelListFold';

function cell(line: number, n: number): HTMLInputElement {
  return screen.getByLabelText(`Line ${line}, label ${n}`);
}

function paste(input: HTMLElement, text: string): void {
  fireEvent.paste(input, { clipboardData: { getData: () => text } });
}

describe('LabelListTable', () => {
  beforeEach(() => {
    resetAllStores();
    useDesignerStore.setState(useDesignerStore.getInitialState());
    useLabelListPreviewStore.setState(INITIAL_LABEL_LIST_PREVIEW_STATE);
    const store = useDesignerStore.getState();
    store.setCompartmentGrid(3, 1);
    store.updateLabel({ enabled: true });
  });

  it('adds a line, saves what is typed on blur and previews the line', () => {
    render(<LabelListTable />);
    fireEvent.click(screen.getByRole('button', { name: 'Add line' }));

    fireEvent.focus(cell(1, 2));
    fireEvent.change(cell(1, 2), { target: { value: 'M3' } });
    fireEvent.blur(cell(1, 2));

    expect(useDesignerStore.getState().params.labelList).toEqual([['', 'M3']]);
    expect(useLabelListPreviewStore.getState().line).toEqual(['', 'M3']);
  });

  it('removes a line', () => {
    useDesignerStore.getState().setLabelList([['a'], ['b']]);
    render(<LabelListTable />);
    fireEvent.click(screen.getByRole('button', { name: 'Remove line 1' }));
    expect(useDesignerStore.getState().params.labelList).toEqual([['b']]);
  });

  it('fills three columns and twelve lines from a spreadsheet paste', () => {
    const lines = Array.from({ length: 12 }, (_, i) => [`A${i}`, `B${i}`, `C${i}`]);
    useDesignerStore.getState().setLabelList([['x']]);
    render(<LabelListTable />);

    paste(cell(1, 1), `${lines.map((l) => l.join('\t')).join('\r\n')}\r\n`);

    expect(useDesignerStore.getState().params.labelList).toEqual(lines);
    expect(cell(12, 3).value).toBe('C11');
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
  });

  it('keeps the lines that fit and says how many it left out', () => {
    useDesignerStore.getState().setLabelList([['x']]);
    render(<LabelListTable />);

    paste(cell(1, 1), Array.from({ length: 105 }, (_, i) => `L${i}\tR${i}`).join('\n'));

    expect(useDesignerStore.getState().params.labelList).toHaveLength(100);
    expect(screen.getByRole('status')).toHaveTextContent(
      '5 lines left out. A list holds 100 lines.'
    );
    expect(screen.getByRole('button', { name: 'Add line' })).toBeDisabled();
  });

  it('says how many lines an edit left out past the size limit', () => {
    const wide = '日'.repeat(50);
    useDesignerStore.getState().setLabelList(Array.from({ length: 69 }, () => [wide, wide, wide]));
    render(<LabelListTable />);
    fireEvent.click(screen.getByRole('button', { name: 'Add line' }));

    fireEvent.focus(cell(70, 1));
    for (const n of [1, 2, 3]) fireEvent.change(cell(70, n), { target: { value: wide } });
    fireEvent.blur(cell(70, 3));

    expect(useDesignerStore.getState().params.labelList).toHaveLength(69);
    expect(screen.queryByLabelText('Line 70, label 1')).not.toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent('1 line left out.');
  });

  it('previews the restored text of the selected line after an undo', () => {
    useDesignerStore.getState().setLabelList([['A']]);
    render(<LabelListTable />);

    fireEvent.focus(cell(1, 1));
    fireEvent.change(cell(1, 1), { target: { value: 'B' } });
    fireEvent.blur(cell(1, 1));
    expect(useLabelListPreviewStore.getState().line).toEqual(['B']);

    act(() => useDesignerStore.getState().undo());

    expect(cell(1, 1).value).toBe('A');
    expect(useLabelListPreviewStore.getState().line).toEqual(['A']);
  });

  it('shows the panel warning on a text that does not fit its label', () => {
    useDesignerStore.getState().setLabelList([['A', 'A much too long caption', 'C']]);
    recordLabelListReport(
      useDesignerStore.getState().generation.epoch,
      ['A', 'A much too long caption', 'C'],
      [{ scope: 'compartment', index: 1 }]
    );
    render(<LabelListTable />);

    expect(screen.getByText('Too long to print at a legible size.')).toBeInTheDocument();
    expect(cell(1, 2)).toHaveAttribute('aria-invalid', 'true');
    expect(cell(1, 1)).toHaveAttribute('aria-invalid', 'false');
  });

  it('says why the list is off without label tabs', () => {
    useDesignerStore.getState().updateLabel({ enabled: false });
    render(<LabelListTable />);
    expect(screen.getByText('Turn on label tabs to use a label list.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Add line' })).not.toBeInTheDocument();
  });
});

describe('LabelListFold', () => {
  beforeEach(() => {
    resetAllStores();
    useDesignerStore.setState(useDesignerStore.getInitialState());
    useLabelListPreviewStore.setState(INITIAL_LABEL_LIST_PREVIEW_STATE);
    useDesignerStore.getState().updateLabel({ enabled: true });
  });

  it('shows the number of lines and stops the preview when it closes', () => {
    useDesignerStore.getState().setLabelList([['a'], ['b']]);
    render(<LabelListFold />);
    const toggle = screen.getByRole('button', { name: /Label list/ });
    expect(screen.getByText('2 lines')).toBeInTheDocument();

    fireEvent.click(toggle);
    fireEvent.focus(cell(2, 1));
    expect(useLabelListPreviewStore.getState().line).toEqual(['b']);

    fireEvent.click(toggle);
    expect(useLabelListPreviewStore.getState().line).toBeNull();
  });
});
