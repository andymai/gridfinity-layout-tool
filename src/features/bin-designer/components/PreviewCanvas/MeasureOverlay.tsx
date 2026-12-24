import { useDesignerMeasure } from '@/features/bin-designer/hooks/useDesignerMeasure';
import { MeasureOverlay as SharedMeasureOverlay } from '@/shared/components/preview/measure/MeasureOverlay';

/** The measure tool in the tool bar, in place of the tools. */
export function MeasureBar() {
  return <SharedMeasureOverlay docked measure={useDesignerMeasure()} />;
}

export function MeasureOverlay() {
  return (
    <div className="pointer-events-none absolute left-1/2 top-3 z-30 -translate-x-1/2">
      <SharedMeasureOverlay measure={useDesignerMeasure()} />
    </div>
  );
}
