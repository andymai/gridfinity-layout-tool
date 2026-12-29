import { useDesignerStore } from '@/features/bin-designer/store';

export function onDesignLeft(left: () => void): () => void {
  const unsubscribe = useDesignerStore.subscribe((now, before) => {
    if (before.currentDesignId && now.currentDesignId !== before.currentDesignId) left();
  });
  const onAddress = (): void => {
    const id = new URLSearchParams(window.location.search).get('id');
    if (id && id !== useDesignerStore.getState().currentDesignId) left();
  };
  window.addEventListener('popstate', onAddress);
  return () => {
    unsubscribe();
    window.removeEventListener('popstate', onAddress);
  };
}
