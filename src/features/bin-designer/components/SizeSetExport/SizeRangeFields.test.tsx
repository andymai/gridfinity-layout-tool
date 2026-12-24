import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, within } from '@testing-library/react';
import type { SizeRanges } from '@/features/bin-designer/batchExport/sizeSet';
import { SizeRangeFields } from './SizeRangeFields';

const ranges: SizeRanges = {
  width: { from: 1, to: 3, step: 1 },
  depth: { from: 1, to: 3, step: 1 },
  height: { from: 3, to: 3, step: 1 },
};

function type(group: string, field: string, value: string): void {
  const input = within(screen.getByRole('group', { name: group })).getByRole('spinbutton', {
    name: field,
  });
  fireEvent.focus(input);
  fireEvent.change(input, { target: { value } });
  fireEvent.keyDown(input, { key: 'Enter' });
}

function show(flat = false) {
  const onChange = vi.fn();
  render(
    <SizeRangeFields
      ranges={ranges}
      minHeight={2}
      flat={flat}
      disabled={false}
      onChange={onChange}
    />
  );
  return onChange;
}

describe('SizeRangeFields', () => {
  it('moves the other end of a range, so that it never runs backwards', () => {
    const onChange = show();
    type('Width', 'From', '5');
    expect(onChange).toHaveBeenLastCalledWith({ ...ranges, width: { from: 5, to: 5, step: 1 } });
    type('Depth', 'To', '0.5');
    expect(onChange).toHaveBeenLastCalledWith({
      ...ranges,
      depth: { from: 0.5, to: 0.5, step: 1 },
    });
  });

  it('keeps a footprint on the half grid, and a height on any value', () => {
    const onChange = show();
    type('Width', 'Step', '0.7');
    expect(onChange).toHaveBeenLastCalledWith({ ...ranges, width: { from: 1, to: 3, step: 0.5 } });
    type('Height', 'To', '4.25');
    expect(onChange).toHaveBeenLastCalledWith({
      ...ranges,
      height: { from: 3, to: 4.25, step: 1 },
    });
  });

  it('asks for no height when the design has no wall', () => {
    show(true);
    expect(screen.queryByRole('group', { name: 'Height' })).not.toBeInTheDocument();
  });
});
