import { PreviewColorPicker } from '../PreviewColorPicker';
import { PreviewBackgroundPicker } from '../PreviewBackgroundPicker';

interface PreviewColorChoicesProps {
  readonly colors: ReadonlyArray<{ readonly color: string; readonly nameKey: string }>;
  readonly previewColor: string;
  readonly onColorSelect: (color: string) => void;
  readonly label: string;
  /** The model's colors come from elsewhere (multi-color), so only the backdrop is offered. */
  readonly backgroundOnly?: boolean;
}

/** Body of a 3D preview's Color popover: the model swatches, then the backdrop. */
export function PreviewColorChoices({
  colors,
  previewColor,
  onColorSelect,
  label,
  backgroundOnly = false,
}: PreviewColorChoicesProps) {
  if (backgroundOnly) return <PreviewBackgroundPicker />;
  return (
    <>
      <div role="listbox" aria-label={label}>
        <PreviewColorPicker
          colors={colors}
          previewColor={previewColor}
          onColorSelect={onColorSelect}
        />
      </div>
      <PreviewBackgroundPicker className="mt-3 border-t border-stroke-subtle pt-3" />
    </>
  );
}
