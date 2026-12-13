import { useLayoutStore } from '@/core/store/layout';
import { useBaseplatePageStore } from '@/features/baseplate/store/baseplatePageStore';

export function useShownLowProfileBase(): boolean | undefined {
  const preview = useBaseplatePageStore((s) => s.previewLowProfile);
  const live = useLayoutStore((s) => s.layout.lowProfileBase);
  return preview ?? live;
}
