import type { ComponentProps } from 'react';
import { useShallow } from 'zustand/react/shallow';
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
  const model = useDisplayedDesigner(useShallow((s) => [s.params, s.envelope, s.structure]));
  const mesh = useDisplayedDesigner((s) => s.generation.mesh);
  useEndMeasure(measure.actions, { model, mesh, arrangement });
  return <SharedMeasureTool measure={measure} {...props} />;
}
