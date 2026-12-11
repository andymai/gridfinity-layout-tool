/**
 * Single-select shape picker shared by feature panels (wall cutouts, handles).
 * The design-system segmented control moves its options into balanced rows
 * when one row is too narrow, so no label wraps in a narrow panel.
 */

import { SegmentedControl } from '@/design-system';

export interface ShapeOption<T extends string> {
  value: T;
  label: string;
}

interface ShapePickerProps<T extends string> {
  options: ReadonlyArray<ShapeOption<T>>;
  value: T;
  onChange: (value: T) => void;
  ariaLabel: string;
}

export function ShapePicker<T extends string>({
  options,
  value,
  onChange,
  ariaLabel,
}: ShapePickerProps<T>) {
  return (
    <SegmentedControl
      aria-label={ariaLabel}
      fullWidth
      options={options.map((opt) => ({ value: opt.value, label: opt.label }))}
      value={value}
      onChange={onChange}
    />
  );
}
