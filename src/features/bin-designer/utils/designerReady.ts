import { useDesignerStore } from '@/features/bin-designer/store';
import {
  designerStartupOver,
  onDesignerStartupEnd,
} from '@/features/bin-designer/utils/designerStartup';

const READY_TIMEOUT_MS = 5000;

export function designerReady(): Promise<void> {
  if (useDesignerStore.getState().currentDesignId || designerStartupOver()) {
    return Promise.resolve();
  }
  return new Promise((resolve) => {
    const done = (): void => {
      clearTimeout(timer);
      unsubscribe();
      stopWaiting();
      resolve();
    };
    const unsubscribe = useDesignerStore.subscribe((state) => {
      if (state.currentDesignId) done();
    });
    const stopWaiting = onDesignerStartupEnd(done);
    const timer = setTimeout(done, READY_TIMEOUT_MS);
  });
}
