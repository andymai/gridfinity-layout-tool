import type { ReactNode } from 'react';
import { SidePanel } from '@/design-system';
import { useTranslation } from '@/i18n';
import { useToolPanelFit } from '@/shared/hooks/useToolPanelFit';

/** docked = the desktop frame (resizable, collapsible); plain = fill the parent. */
export type DesignerPanelFrameKind = 'docked' | 'plain';

/** The one frame every designer panel sits in, so they share a width and its saved size. */
export function DesignerPanelFrame({
  frame,
  children,
}: {
  readonly frame: DesignerPanelFrameKind;
  readonly children: ReactNode;
}) {
  const t = useTranslation();
  const fit = useToolPanelFit();
  if (frame === 'plain') return <>{children}</>;
  return (
    <SidePanel.Root
      side="left"
      minWidth={280}
      maxWidth={480}
      widthCap={fit.widthCap}
      defaultWidth={320}
      persistKey="gridfinity-designer-panel"
      labels={{
        collapse: t('binDesigner.panel.collapse'),
        expand: t('binDesigner.panel.expand'),
        resize: t('binDesigner.panel.resize'),
      }}
      railTitle={t('binDesigner.panel.railTitle')}
      yielded={fit.yielded}
    >
      {children}
    </SidePanel.Root>
  );
}
