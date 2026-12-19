import type { ReactNode } from 'react';
import { SidePanel } from '@/design-system';
import { useTranslation } from '@/i18n';
import { useToolPanelFit } from '@/shared/hooks/useToolPanelFit';
import { BASEPLATE_PANEL_KEY } from '../../utils/showBaseplateSettings';

/** The desktop column of the baseplate's settings, which shows as a rail while a dock needs its room. */
export function BaseplatePanelFrame({ children }: { readonly children: ReactNode }) {
  const t = useTranslation();
  const fit = useToolPanelFit();
  return (
    <SidePanel.Root
      side="left"
      minWidth={288}
      maxWidth={420}
      widthCap={fit.widthCap}
      defaultWidth={288}
      persistKey={BASEPLATE_PANEL_KEY}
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
