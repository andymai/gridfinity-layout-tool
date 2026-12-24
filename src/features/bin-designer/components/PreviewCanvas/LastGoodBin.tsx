import { useLayoutEffect, useMemo } from 'react';
import type { ReactNode } from 'react';
import type { GoodBuild } from '@/features/bin-designer/types';
import {
  createDisplayedDesignerApi,
  DisplayedDesignProvider,
  useGetDisplayed,
} from '@/features/bin-designer/store/displayedDesign';
import { canvasView } from '@/features/bin-designer/components/PreviewCanvas/canvasViews';

interface LastGoodBinProps {
  readonly build: GoodBuild;
  /** A canvas in the `preview` role. */
  readonly children: ReactNode;
}

/** Shows an earlier bin of this design, while the live one has no model. */
export function LastGoodBin({ build, children }: LastGoodBinProps) {
  const api = useMemo(() => {
    const override = {
      params: build.params,
      generation: { status: 'complete' as const, mesh: build.mesh, isDraft: build.isDraft },
      splitPieceMeshes: [],
    };
    return createDisplayedDesignerApi({ getOverride: () => override, subscribe: () => () => {} });
  }, [build]);

  const getLive = useGetDisplayed();
  // A layout effect, since the canvas below still has its camera then.
  useLayoutEffect(
    () => () => {
      const view = canvasView('preview')?.read();
      if (view && getLive().designSession === build.session) canvasView('live')?.write(view);
    },
    [build, getLive]
  );

  return <DisplayedDesignProvider value={api}>{children}</DisplayedDesignProvider>;
}
