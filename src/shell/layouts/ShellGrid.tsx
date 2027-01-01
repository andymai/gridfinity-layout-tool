import { useLayoutStore } from '@/core/store/layout';
import { DesignsTrayButton } from '@/features/design-linking/components/DesignsTrayButton';
import { Grid } from '@/features/grid-editor';
import { BackgroundMountBoundary } from '@/shared/components/BackgroundMountBoundary';
import { lazyWithRetry, namedExport } from '@/shared/utils/lazyWithRetry';
import { CollabGridOverlay } from '@/shell/Collab/CollabGridOverlay';

const MobileGridToolbar = lazyWithRetry(() =>
  import('@/shell/Mobile').then(namedExport('MobileGridToolbar'))
);

const FirstFileStep = lazyWithRetry(() =>
  import('@/shell/FirstFileStep').then(namedExport('FirstFileStep'))
);

const BinDesignButton = lazyWithRetry(() =>
  import('@/features/design-linking/components/BinDesignButton').then(
    namedExport('BinDesignButton')
  )
);

const renderToolbarAction = (narrow: boolean) => <DesignsTrayButton narrow={narrow} />;

interface ShellGridProps {
  shouldShowDrawTutorial: boolean;
}

/** `Grid` with the shell-owned slots bound: the mobile toolbar, the collab overlays and the selected bin's design button. */
export function ShellGrid({ shouldShowDrawTutorial }: ShellGridProps) {
  const hasBins = useLayoutStore((s) => s.layout.bins.length > 0);
  return (
    <div className="relative flex min-h-0 flex-1 flex-col">
      <Grid
        shouldShowDrawTutorial={shouldShowDrawTutorial}
        renderMobileToolbar={(fitToScreen) => <MobileGridToolbar onFitToScreen={fitToScreen} />}
        collabOverlay={<CollabGridOverlay />}
        renderSelectedBinAction={(bin) => (
          <BackgroundMountBoundary mountName="BinDesignButton">
            <BinDesignButton bin={bin} />
          </BackgroundMountBoundary>
        )}
        renderToolbarAction={renderToolbarAction}
      />
      {hasBins && (
        <BackgroundMountBoundary mountName="FirstFileStep">
          <FirstFileStep />
        </BackgroundMountBoundary>
      )}
    </div>
  );
}
