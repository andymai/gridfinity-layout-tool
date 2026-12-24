import { CONSTRAINTS } from '@/core/constants';
import { Stepper } from '@/design-system/Stepper';
import type { SizeInput } from '@/shared/analytics/posthog/editorEvents';

interface GridDimensionStepperProps {
  readonly label: string;
  readonly value: number;
  readonly onChange: (value: number) => void;
  readonly halfGridMode: boolean;
  readonly disabled: boolean;
  readonly onEdited?: (input: SizeInput) => void;
}

/** Compact stepper for a custom grid width or depth dimension (grid units). */
export function GridDimensionStepper({
  label,
  value,
  onChange,
  halfGridMode,
  disabled,
  onEdited,
}: GridDimensionStepperProps) {
  const step = halfGridMode ? 0.5 : 1;
  return (
    <div className="flex flex-col gap-0.5">
      <span className="text-xs text-content-tertiary">{label}</span>
      <Stepper
        size="md"
        value={value}
        onChange={(v) => {
          onEdited?.('in_field');
          onChange(v);
        }}
        onStep={(delta) => {
          onEdited?.('by_button');
          onChange(
            Math.min(CONSTRAINTS.GRID_MAX, Math.max(CONSTRAINTS.GRID_MIN, value + delta * step))
          );
        }}
        disabled={disabled}
        min={CONSTRAINTS.GRID_MIN}
        max={CONSTRAINTS.GRID_MAX}
        step={step}
        aria-label={label}
      />
    </div>
  );
}
