import type { MobilePanel } from '@/core/store';
import type { TFunction } from '@/i18n';

export function getPanelTitle(panel: NonNullable<MobilePanel>, t: TFunction): string {
  switch (panel) {
    case 'layers':
      return t('mobile.panel.layersAndBins');
    case 'inspector':
      return t('rightPanel.binProperties');
    case 'categories':
      return t('common.categories');
    case 'print':
      return t('rightPanel.binList');
    case 'settings':
      return t('settings.title');
    case 'layouts':
      return t('mobile.panel.myLayouts');
    case 'participants':
      return t('mobile.panel.collaborators');
  }
}
