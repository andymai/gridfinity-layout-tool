import { useDesignerMeasure } from '@/features/bin-designer/hooks/useDesignerMeasure';
import { MeasureOverlay } from '@/shared/components/preview/measure/MeasureOverlay';

/** The measure tool in the tool bar, in place of the tools. */
export function MeasureBar() {
  return <MeasureOverlay measure={useDesignerMeasure()} />;
}
