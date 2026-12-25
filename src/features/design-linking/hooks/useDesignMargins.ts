import { useEffect } from 'react';
import { useLayoutStore } from '@/core/store';
import type { Layout } from '@/core/types';
import { useTranslation } from '@/i18n';
import type { TFunction } from '@/i18n';
import { useLatestRef } from '@/shared/hooks';

const linksDesigns = (layout: Layout): boolean =>
  layout.bins.some((bin) => bin.linkedDesignId !== undefined);

/** Most visits link no design, so the watcher loads at the first own edit of a layout that does. */
function watchFromFirstEdit(translate: () => TFunction): () => void {
  let gone = false;
  const listen = (): (() => void) => {
    const stop = useLayoutStore.subscribe((state, previous) => {
      const { activeLayoutId, layout, lastEditSource } = state;
      if (layout === previous.layout || activeLayoutId !== previous.activeLayoutId) return;
      if (lastEditSource !== 'local') return;
      if (!linksDesigns(layout) && !linksDesigns(previous.layout)) return;
      stop();
      import('./watchMargins').then(
        ({ watchMargins }) => {
          if (gone) return;
          stopWatching = watchMargins(translate, {
            layoutId: activeLayoutId,
            before: previous.layout,
          });
        },
        () => {
          if (!gone) stopWatching = listen();
        }
      );
    });
    return stop;
  };
  let stopWatching = listen();
  return () => {
    gone = true;
    stopWatching();
  };
}

export function useDesignMargins(): void {
  const t = useTranslation();
  const tRef = useLatestRef(t);
  useEffect(() => watchFromFirstEdit(() => tRef.current), [tRef]);
}
