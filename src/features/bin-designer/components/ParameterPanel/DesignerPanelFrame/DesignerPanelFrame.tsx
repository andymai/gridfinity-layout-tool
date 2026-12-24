import type { ReactNode } from 'react';
import { SidePanel } from '@/design-system';
import { useTranslation } from '@/i18n';
import { useToolPanelFit } from '@/shared/hooks/useToolPanelFit';
import { DESIGNER_PANEL_KEY } from '@/features/bin-designer/utils/showDesignerSettings';

/** docked = the desktop frame (resizable, collapsible); plain = fill the parent. */
export type DesignerPanelFrameKind = 'docked' | 'plain';

interface DesignerPanelFrameProps {
  readonly frame: DesignerPanelFrameKind;
  readonly children: ReactNode;
}

export function DesignerPanelFrame({ frame, children }: DesignerPanelFrameProps) {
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
      persistKey={DESIGNER_PANEL_KEY}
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
