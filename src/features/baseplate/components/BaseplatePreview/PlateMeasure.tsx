import type { ComponentProps } from 'react';
import type { MeasureStore } from '@/shared/components/preview/measure/measureStore';
import { useMeasureControl } from '@/shared/components/preview/measure/measureStore';
import { MeasureOverlay } from '@/shared/components/preview/measure/MeasureOverlay';
import { MeasureTool } from '@/shared/components/preview/measure/MeasureTool';

interface PlateMeasureToolProps extends Omit<ComponentProps<typeof MeasureTool>, 'measure'> {
  readonly store: MeasureStore;
}

/** These read the measurement themselves, so that a pick does not redraw the preview. */
export function PlateMeasureTool({ store, ...props }: PlateMeasureToolProps) {
  return <MeasureTool measure={useMeasureControl(store)} {...props} />;
}

export function PlateMeasureOverlay({
  store,
  docked = false,
}: {
  readonly store: MeasureStore;
  /** In the tool bar, in place of the tools. */
  readonly docked?: boolean;
}) {
  return <MeasureOverlay docked={docked} measure={useMeasureControl(store)} />;
}
