import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { useSettingsStore } from '@/core/store';
import type { SceneShape } from '@/shared/scanTrace';
import { ScanToolList } from './ScanToolList';

vi.mock('@/i18n', async () => await import('@/test/mocks/i18nEcho'));

const box = (w: number, h: number): SceneShape => {
  const points = [
    { x: 0, y: 0 },
    { x: w, y: 0 },
    { x: w, y: h },
    { x: 0, y: h },
  ];
  return { imagePoints: points, outputPoints: points };
};

describe('ScanToolList', () => {
  it('names a tool as the AI named it, beside its number, and numbers one with no name', () => {
    render(
      <ScanToolList
        shapes={[{ ...box(120, 30), name: 'Ice cream scoop' }, box(40, 12)]}
        units="mm"
        onRemove={vi.fn()}
      />
    );
    expect(screen.getByText('Ice cream scoop')).toBeInTheDocument();
    expect(screen.getAllByText('scan.review.toolLabel')).toHaveLength(1);
  });

  it('asks for a look at a tool whose edge ran under the measuring strip', () => {
    render(
      <ScanToolList
        shapes={[{ ...box(120, 30), underStrip: true }, box(40, 12)]}
        units="mm"
        onRemove={vi.fn()}
      />
    );
    expect(screen.getAllByText('scan.review.underStrip')).toHaveLength(1);
  });

  it('says so when a tool’s outline stops at the edge of the sheet', () => {
    render(
      <ScanToolList
        shapes={[{ ...box(120, 30), offSheet: true }, box(40, 12)]}
        units="mm"
        onRemove={vi.fn()}
      />
    );
    expect(screen.getAllByText('scan.review.offSheet')).toHaveLength(1);
  });

  it('numbers each tool and shows its size in millimetres', () => {
    render(<ScanToolList shapes={[box(120, 30), box(40, 12.5)]} units="mm" onRemove={vi.fn()} />);
    expect(screen.getAllByText('scan.review.toolLabel')).toHaveLength(2);
    expect(screen.getByText('1')).toBeInTheDocument();
    expect(screen.getByText('2')).toBeInTheDocument();
    expect(screen.getAllByText('binDesigner.cutouts.scanImport.resultSize')).toHaveLength(2);
  });

  it('shows no size for an unscaled scan', () => {
    render(<ScanToolList shapes={[box(120, 30), box(40, 12)]} units="px" onRemove={vi.fn()} />);
    expect(screen.queryByText('binDesigner.cutouts.scanImport.resultSize')).toBeNull();
  });

  it('removes the tool whose button was pressed', () => {
    const onRemove = vi.fn();
    render(<ScanToolList shapes={[box(120, 30), box(40, 12)]} units="mm" onRemove={onRemove} />);
    fireEvent.click(screen.getAllByLabelText('scan.review.removeTool')[1]);
    expect(onRemove).toHaveBeenCalledWith(1);
  });

  it('locks removal while the outlines are changing', () => {
    render(
      <ScanToolList shapes={[box(120, 30), box(40, 12)]} units="mm" disabled onRemove={vi.fn()} />
    );
    for (const button of screen.getAllByLabelText('scan.review.removeTool')) {
      expect(button).toBeDisabled();
    }
  });

  it('sizes the tools by the box they land in, not the box of the photo', () => {
    const a = Math.PI / 6;
    const turned = [
      [-50, -10],
      [50, -10],
      [50, 10],
      [-50, 10],
    ].map(([x, y]) => ({
      x: x * Math.cos(a) - y * Math.sin(a),
      y: x * Math.sin(a) + y * Math.cos(a),
    }));
    // In centimetres, each size carries its millimetres as a tooltip, which the echo can read.
    useSettingsStore.getState().updateSetting('measureUnit', 'cm');
    try {
      render(
        <ScanToolList
          shapes={[{ imagePoints: turned, outputPoints: turned }, box(40, 12)]}
          units="mm"
          onRemove={vi.fn()}
        />
      );
      const sizes = screen.getAllByText('binDesigner.cutouts.scanImport.resultSize');
      expect(sizes[0]).toHaveAttribute('title', '100 × 20 units.symbol.mm');
      expect(sizes[1]).toHaveAttribute('title', '40 × 12 units.symbol.mm');
    } finally {
      useSettingsStore.getState().updateSetting('measureUnit', 'mm');
    }
  });

  it('opens a length field on the row asked, and hands its length on', () => {
    const onSetLength = vi.fn();
    render(
      <ScanToolList
        shapes={[box(120, 30), box(40, 12)]}
        units="mm"
        onRemove={vi.fn()}
        onSetLength={onSetLength}
      />
    );
    const [, second] = screen.getAllByLabelText('scan.review.setLengthTool');
    fireEvent.click(second);
    expect(second).toHaveAttribute('aria-expanded', 'true');
    const field = screen.getByLabelText('scan.review.lengthLabel');
    expect(field).toHaveValue('40');
    fireEvent.change(field, { target: { value: '38' } });
    fireEvent.click(screen.getByRole('button', { name: 'scan.review.lengthApply' }));
    expect(onSetLength).toHaveBeenCalledWith(1, 38);
    expect(screen.queryByLabelText('scan.review.lengthLabel')).toBeNull();
  });

  it('offers no length without a handler for it', () => {
    render(<ScanToolList shapes={[box(120, 30), box(40, 12)]} units="mm" onRemove={vi.fn()} />);
    expect(screen.queryByLabelText('scan.review.setLengthTool')).toBeNull();
  });

  it('points at a row while a mouse hovers it, and keeps a touched row pointed', () => {
    const onPoint = vi.fn();
    const { rerender } = render(
      <ScanToolList
        shapes={[box(120, 30), box(40, 12)]}
        units="mm"
        onRemove={vi.fn()}
        onPoint={onPoint}
      />
    );
    const [first, second] = screen.getAllByRole('listitem');
    fireEvent.pointerEnter(first, { pointerType: 'mouse' });
    expect(onPoint).toHaveBeenLastCalledWith(0);
    fireEvent.pointerLeave(first, { pointerType: 'mouse' });
    expect(onPoint).toHaveBeenLastCalledWith(null);

    onPoint.mockClear();
    fireEvent.pointerDown(second, { pointerType: 'touch' });
    fireEvent.pointerLeave(second, { pointerType: 'touch' });
    expect(onPoint.mock.calls).toEqual([[1]]);

    rerender(
      <ScanToolList
        shapes={[box(120, 30), box(40, 12)]}
        units="mm"
        onRemove={vi.fn()}
        onPoint={onPoint}
        pointed={1}
      />
    );
    expect(screen.getAllByRole('listitem')[1]).toHaveClass('bg-surface-hover');
  });

  it('keeps the open length field with its tool when the list changes', () => {
    const [first, second] = [box(120, 30), box(40, 12)];
    const { rerender } = render(
      <ScanToolList shapes={[first, second]} units="mm" onRemove={vi.fn()} onSetLength={vi.fn()} />
    );
    fireEvent.click(screen.getAllByLabelText('scan.review.setLengthTool')[1]);
    expect(screen.getByLabelText('scan.review.lengthLabel')).toHaveValue('40');

    // The first tool goes, so the second one moves up a row, and its field with it.
    rerender(
      <ScanToolList shapes={[second]} units="mm" onRemove={vi.fn()} onSetLength={vi.fn()} />
    );
    expect(screen.getByLabelText('scan.review.setLengthTool')).toHaveAttribute(
      'aria-expanded',
      'true'
    );

    // A new search traces new outlines, so no field stays open.
    rerender(
      <ScanToolList shapes={[box(40, 12)]} units="mm" onRemove={vi.fn()} onSetLength={vi.fn()} />
    );
    expect(screen.queryByLabelText('scan.review.lengthLabel')).toBeNull();
  });

  it('holds the length back while a redraw is under way', () => {
    const onSetLength = vi.fn();
    const shapes = [box(120, 30), box(40, 12)];
    const { rerender } = render(
      <ScanToolList shapes={shapes} units="mm" onRemove={vi.fn()} onSetLength={onSetLength} />
    );
    fireEvent.click(screen.getAllByLabelText('scan.review.setLengthTool')[0]);
    rerender(
      <ScanToolList
        shapes={shapes}
        units="mm"
        disabled
        onRemove={vi.fn()}
        onSetLength={onSetLength}
      />
    );
    const field = screen.getByLabelText('scan.review.lengthLabel');
    expect(screen.getByRole('button', { name: 'scan.review.lengthApply' })).toBeDisabled();
    fireEvent.keyDown(field, { key: 'Enter' });
    expect(onSetLength).not.toHaveBeenCalled();
  });

  it('keeps a length being typed when a tool above it goes', () => {
    const [first, second] = [box(120, 30), box(40, 12)];
    const { rerender } = render(
      <ScanToolList shapes={[first, second]} units="mm" onRemove={vi.fn()} onSetLength={vi.fn()} />
    );
    fireEvent.click(screen.getAllByLabelText('scan.review.setLengthTool')[1]);
    fireEvent.change(screen.getByLabelText('scan.review.lengthLabel'), {
      target: { value: '33' },
    });
    rerender(
      <ScanToolList shapes={[second]} units="mm" onRemove={vi.fn()} onSetLength={vi.fn()} />
    );
    expect(screen.getByLabelText('scan.review.lengthLabel')).toHaveValue('33');
  });
});
