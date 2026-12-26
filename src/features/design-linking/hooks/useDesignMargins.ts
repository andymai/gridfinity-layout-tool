import { useEffect } from 'react';
import { useLayoutStore } from '@/core/store';
import type { Layout } from '@/core/types';
import { useTranslation } from '@/i18n';
import type { TFunction } from '@/i18n';
import { useLatestRef } from '@/shared/hooks';
import { isAutomatic } from '../domain/automaticEdit';
import type { FirstEdit } from './watchMargins';

const linksDesigns = (layout: Layout): boolean =>
  layout.bins.some((bin) => bin.linkedDesignId !== undefined);

/** Most visits link no design, so the watcher loads at the first own edit of a layout that does. */
function watchFromFirstEdit(translate: () => TFunction): () => void {
  let gone = false;
  let loading = false;
  let first: FirstEdit | null = null;
  const stopListening = useLayoutStore.subscribe((state, previous) => {
    const { activeLayoutId, layout, lastEditSource } = state;
    if (activeLayoutId !== previous.activeLayoutId) {
      first = null;
      return;
    }
    if (layout === previous.layout) return;
    if (lastEditSource !== 'local') {
      first = null;
      return;
    }
    if (state.plateLoads !== previous.plateLoads || isAutomatic()) return;
    if (first === null && !linksDesigns(layout) && !linksDesigns(previous.layout)) return;
    first ??= { layoutId: activeLayoutId, before: previous.layout };
    if (loading) return;
    loading = true;
    import('./watchMargins').then(
      ({ watchMargins }) => {
        if (gone) return;
        stopListening();
        stop = watchMargins(translate, first);
      },
      () => {
        loading = false;
      }
    );
  });
  let stop = stopListening;
  return () => {
    gone = true;
    stop();
  };
}

/** Mount it once, outside the routes: the baseplate page also changes the margin. */
export function useDesignMargins(): void {
  const t = useTranslation();
  const tRef = useLatestRef(t);
  useEffect(() => watchFromFirstEdit(() => tRef.current), [tRef]);
}
