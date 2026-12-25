/**
 * Container for all design linking dialogs and auto-sync listeners.
 *
 * Renders all dialogs that are controlled by the linking store.
 * Each dialog uses createPortal to render to document.body.
 * Also mounts event listeners for bidirectional design-bin auto-sync.
 * Mount it once, in App.tsx: a second mount repeats every sync.
 */

import { SyncDimensionsDialog } from '../Dialogs/SyncDimensionsDialog';
import { DeleteDesignWarningDialog } from '../Dialogs/DeleteDesignWarningDialog';
import { LinkDesignDialog } from '../Dialogs/LinkDesignDialog';
import { BlockedResizeDialog } from '../Dialogs/BlockedResizeDialog';
import { DesignerUpdatedDialog } from '../Dialogs/DesignerUpdatedDialog';
import {
  useDesignSavedListener,
  useBinResizedListener,
  useDesignMargins,
  useKnifeRestPairing,
  useNewDesignFromDraw,
} from '@/features/design-linking/hooks';

export function DesignLinkingDialogs() {
  // Auto-sync listeners (design→bins and bin→design cascade)
  useDesignSavedListener();
  useBinResizedListener();
  useDesignMargins();
  useKnifeRestPairing();
  useNewDesignFromDraw();

  return (
    <>
      <SyncDimensionsDialog />
      <DeleteDesignWarningDialog />
      <LinkDesignDialog />
      <BlockedResizeDialog />
      <DesignerUpdatedDialog />
    </>
  );
}
