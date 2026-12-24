import type { ComponentProps } from 'react';
import { useDesignerMeasure } from '@/features/bin-designer/hooks/useDesignerMeasure';
import { useDisplayedDesigner } from '@/features/bin-designer/store/displayedDesign';
import { MeasureTool as SharedMeasureTool } from '@/shared/components/preview/measure/MeasureTool';
import { useEndMeasure } from '@/shared/components/preview/measure/useEndMeasure';

interface MeasureToolProps extends Omit<ComponentProps<typeof SharedMeasureTool>, 'measure'> {
  /** Names where the parts are. */
  readonly arrangement: string;
}

/** Reads the measurement here, so that a pick does not redraw the whole preview. */
export function MeasureTool({ arrangement, ...props }: MeasureToolProps) {
  const measure = useDesignerMeasure();
  useEndMeasure(
    measure.actions,
    useDisplayedDesigner((s) => s.params),
    arrangement
  );
  return <SharedMeasureTool measure={measure} {...props} />;
}
