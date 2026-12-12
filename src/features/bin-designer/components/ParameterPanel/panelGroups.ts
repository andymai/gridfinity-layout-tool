import { ICON_PATHS } from '@/shared/constants/iconPaths';
import type { PanelGroup } from './groupModified';

export interface PanelGroupDef {
  readonly id: PanelGroup;
  readonly labelKey: string;
  readonly iconPaths: readonly string[];
}

export const PANEL_GROUPS: readonly PanelGroupDef[] = [
  { id: 'shape', labelKey: 'binDesigner.group.shape', iconPaths: ICON_PATHS.cube },
  { id: 'top', labelKey: 'binDesigner.group.top', iconPaths: ICON_PATHS.layers },
  { id: 'interior', labelKey: 'binDesigner.group.interior', iconPaths: ICON_PATHS.dashboard },
  { id: 'base', labelKey: 'binDesigner.group.base', iconPaths: ICON_PATHS.baseplate },
  { id: 'text', labelKey: 'binDesigner.group.text', iconPaths: ICON_PATHS.text },
  { id: 'appearance', labelKey: 'binDesigner.group.appearance', iconPaths: ICON_PATHS.brush },
];
