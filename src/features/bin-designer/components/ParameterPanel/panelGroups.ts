import { ICON_PATHS } from '@/shared/constants/iconPaths';
import type { PanelGroup } from './groupModified';

export interface PanelGroupDef {
  readonly id: PanelGroup;
  readonly labelKey: string;
  readonly iconPaths: readonly string[];
}

/** The panel's groups in reading order, shared by the scroll view, the rail and search. */
export const PANEL_GROUPS: readonly PanelGroupDef[] = [
  { id: 'shape', labelKey: 'binDesigner.group.shape', iconPaths: ICON_PATHS.cube },
  { id: 'lid', labelKey: 'binDesigner.group.lid', iconPaths: ICON_PATHS.layers },
  { id: 'interior', labelKey: 'binDesigner.group.interior', iconPaths: ICON_PATHS.dashboard },
  { id: 'base', labelKey: 'binDesigner.group.base', iconPaths: ICON_PATHS.baseplate },
  { id: 'finishing', labelKey: 'binDesigner.group.finishing', iconPaths: ICON_PATHS.brush },
];
