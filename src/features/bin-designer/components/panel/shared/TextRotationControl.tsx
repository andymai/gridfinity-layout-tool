import { SegmentedControl } from '@/design-system';
import { useTranslation } from '@/i18n';
import { FieldLabel } from '@/shared/components/PanelText';
import type { TextQuarterTurn } from '@/features/bin-designer/types';
import { TEXT_QUARTER_TURNS, isTextQuarterTurn } from '@/features/bin-designer/types';

interface TextRotationControlProps {
  readonly value: TextQuarterTurn;
  readonly onChange: (turn: TextQuarterTurn) => void;
}

/** Quarter turns for a caption on a flat face: the lid or the floor. */
export function TextRotationControl({ value, onChange }: TextRotationControlProps) {
  const t = useTranslation();
  const label = t('binDesigner.lid.text.rotation');
  return (
    <div>
      <FieldLabel>{label}</FieldLabel>
      <SegmentedControl
        aria-label={label}
        activeStyle="accent"
        fullWidth
        size="sm"
        value={String(value)}
        onChange={(picked) => {
          const turn = Number(picked);
          if (isTextQuarterTurn(turn)) onChange(turn);
        }}
        options={TEXT_QUARTER_TURNS.map((turn) => ({
          value: String(turn),
          label: t('binDesigner.lid.text.rotationOption', { angle: turn }),
        }))}
      />
    </div>
  );
}
