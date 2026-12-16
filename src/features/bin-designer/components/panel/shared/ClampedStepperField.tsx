import { clamp } from '@/shared/utils/math';
import { StepperField } from './StepperField';

interface ClampedStepperFieldProps {
  readonly label: string;
  readonly value: number;
  readonly min: number;
  readonly max: number;
  readonly step: number;
  readonly onChange: (value: number) => void;
}

/** A stepper whose typed and stepped values both stay in range. */
export function ClampedStepperField({
  label,
  value,
  min,
  max,
  step,
  onChange,
}: ClampedStepperFieldProps) {
  return (
    <StepperField
      label={label}
      aria-label={label}
      value={value}
      onChange={(v) => onChange(clamp(v, min, max))}
      onStep={(delta) => onChange(clamp(value + delta * step, min, max))}
      min={min}
      max={max}
      step={step}
      size="md"
      fullWidth
    />
  );
}
