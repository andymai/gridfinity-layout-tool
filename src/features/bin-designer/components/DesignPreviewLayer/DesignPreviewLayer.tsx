/**
 * A proposed design, drawn in a second canvas over the live one. It shows
 * once the proposal has a mesh, and fades out over the live canvas after
 * Apply once the live canvas has caught up.
 */

import { useEffect, useState } from 'react';
import { useTranslation } from '@/i18n';
import { useSettingsStore } from '@/core/store/settings';
import { usePreviewAnswer } from '@/shared/askAi/previewAnswer';
import { ProposalBar } from '@/shared/components/preview/bars/ProposalBar';
import { usePrefersReducedMotion } from '@/shared/hooks/usePrefersReducedMotion';
import {
  DisplayedDesignProvider,
  createDisplayedDesignerApi,
  type DisplayedOverride,
} from '@/features/bin-designer/store/displayedDesign';
import {
  useDesignPreviewStore,
  type DesignPreviewSession,
} from '@/features/bin-designer/store/designPreview';
import {
  DESIGN_PREVIEW_LEAVE_MS,
  finishDesignPreviewLeave,
} from '@/features/bin-designer/utils/designPreview';
import { PreviewCanvas } from '../PreviewCanvas';

function PreviewLayerCanvas({ initial, open }: { initial: DesignPreviewSession; open: boolean }) {
  // The last session stays readable while this unmounts, so a store callback
  // in between never reads a missing preview.
  const [api] = useState(() => {
    let last: DisplayedOverride = initial;
    return createDisplayedDesignerApi({
      getOverride: () => {
        last = useDesignPreviewStore.getState().session ?? last;
        return last;
      },
      subscribe: (listener) => useDesignPreviewStore.subscribe(listener),
    });
  });
  return (
    <DisplayedDesignProvider value={api}>
      <PreviewCanvas canvasRole="preview" answerBar={open && <ProposalBar />} />
    </DisplayedDesignProvider>
  );
}

export function DesignPreviewLayer() {
  const t = useTranslation();
  const session = useDesignPreviewStore((s) => s.session);
  const prefersReducedMotion = usePrefersReducedMotion();
  const reduceMotionSetting = useSettingsStore((s) => s.settings.reduceMotion);
  const reduceMotion = prefersReducedMotion || reduceMotionSetting;
  const leaving = session?.phase === 'leaving';
  const open = session?.phase === 'open';
  const hasBar = usePreviewAnswer((s) => s.answer !== null);

  useEffect(() => {
    if (leaving && reduceMotion) finishDesignPreviewLeave();
  }, [leaving, reduceMotion]);

  if (!session?.generation.mesh) return null;

  return (
    <div
      className={`absolute inset-0 z-40 bg-surface ${
        reduceMotion ? '' : 'transition-opacity ease-out'
      } ${leaving ? 'pointer-events-none opacity-0' : 'opacity-100'}`}
      style={reduceMotion ? undefined : { transitionDuration: `${DESIGN_PREVIEW_LEAVE_MS}ms` }}
      data-chrome="quiet"
      data-testid="design-preview-layer"
    >
      <PreviewLayerCanvas initial={session} open={open} />
      {open && !hasBar && (
        <span className="pointer-events-none absolute left-3 top-3 z-30 rounded-full bg-accent px-3 py-1 text-xs font-medium text-on-accent shadow-md max-md:top-17">
          {t('binDesigner.preview.proposedBadge')}
        </span>
      )}
    </div>
  );
}
