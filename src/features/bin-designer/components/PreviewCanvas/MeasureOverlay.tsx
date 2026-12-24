import { useDesignerMeasure } from '@/features/bin-designer/hooks/useDesignerMeasure';
import { MeasureOverlay as SharedMeasureOverlay } from '@/shared/components/preview/measure/MeasureOverlay';

export function MeasureOverlay() {
  return (
    <div className="pointer-events-none absolute left-1/2 top-3 z-30 -translate-x-1/2">
      <SharedMeasureOverlay measure={useDesignerMeasure()} />
    </div>
  );
}
