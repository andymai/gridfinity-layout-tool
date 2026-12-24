import type { ComponentProps } from 'react';
import { useDesignerMeasure } from '@/features/bin-designer/hooks/useDesignerMeasure';
import { MeasureTool as SharedMeasureTool } from '@/shared/components/preview/measure/MeasureTool';

/** Reads the measurement here, so that a pick does not redraw the whole preview. */
export function MeasureTool(props: Omit<ComponentProps<typeof SharedMeasureTool>, 'measure'>) {
  return <SharedMeasureTool measure={useDesignerMeasure()} {...props} />;
}
