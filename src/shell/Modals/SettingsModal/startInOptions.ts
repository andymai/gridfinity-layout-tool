import type { StartIn } from '@/core/store/settings.types';

export const START_IN_LABELS = {
  last: 'settings.general.startIn.last',
  layout: 'toolSwitcher.layout',
  designer: 'toolSwitcher.binDesigner',
  baseplate: 'toolSwitcher.baseplateGenerator',
} as const satisfies Record<StartIn, string>;
