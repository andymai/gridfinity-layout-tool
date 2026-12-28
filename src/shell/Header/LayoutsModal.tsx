import { LayoutManagerModal } from '@/features/layout-library/components/LayoutManagerModal';
import type { ShareModalRenderProps } from '@/features/layout-library/components/LayoutManagerModal';
import { ShareModal } from '@/features/cloud-share/components/ShareModal';
// An import in this window checks its designs with it, also without a connection.
import '@/features/bin-designer/utils/storableParams';

/**
 * The layouts window with the share dialog that only it opens, so both arrive
 * in one lazy chunk. Import this file lazily: a static import, or one of
 * `ShareModal` by itself, puts the dialog back into startup.
 */
export function LayoutsModal({ onClose }: { onClose: () => void }) {
  return (
    <LayoutManagerModal
      isOpen
      onClose={onClose}
      renderShareModal={(props: ShareModalRenderProps) => <ShareModal {...props} />}
    />
  );
}
