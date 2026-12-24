import { useMemo } from 'react';
import type { ComponentProps } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { useSettingsStore } from '@/core/store/settings';
import { useDesignerMeasure } from '@/features/bin-designer/hooks/useDesignerMeasure';
import { useLayoutPrintBed } from '@/features/bin-designer/hooks/useLayoutPrintBed';
import { useDisplayedDesigner } from '@/features/bin-designer/store/displayedDesign';
import { MeasureTool as SharedMeasureTool } from '@/shared/components/preview/measure/MeasureTool';
import { useEndMeasure } from '@/shared/components/preview/measure/useEndMeasure';

interface MeasureToolProps extends Omit<ComponentProps<typeof SharedMeasureTool>, 'measure'> {
  /** The scene draws the pieces of a split bin, and not the whole one. */
  readonly inPieces: boolean;
  /** Names where the parts are. */
  readonly arrangement: string;
}

/** Reads the measurement here, so that a pick does not redraw the whole preview. */
export function MeasureTool({ inPieces, arrangement, ...props }: MeasureToolProps) {
  const measure = useDesignerMeasure();
  const design = useDisplayedDesigner(useShallow((s) => [s.params, s.envelope, s.structure]));
  // These rebuild a bin too, and are not part of its design.
  const print = useSettingsStore(
    useShallow(({ settings }) => [settings.printSettings.nozzleSizeMm, settings.splitMode])
  );
  const bed = useLayoutPrintBed();
  const model = useMemo(() => [design, print, bed], [design, print, bed]);
  const built = useDisplayedDesigner(
    useShallow((s) => [s.generation.mesh, s.ui.splitPieceMeshes] as const)
  );
  const [whole, pieces] = built;
  const drawn = useMemo(() => [inPieces ? pieces : whole], [inPieces, pieces, whole]);
  useEndMeasure(measure.actions, { model, drawn, built, arrangement });
  return <SharedMeasureTool measure={measure} {...props} />;
}
