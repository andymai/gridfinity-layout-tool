import type { SyncAdapters } from '@/core/sync/adapters/types';
import { layoutAdapter } from '@/core/sync/adapters/layoutAdapter';
import { folderAdapter } from '@/core/sync/adapters/folderAdapter';
import { settingsAdapter } from '@/core/sync/adapters/settingsAdapter';
// Deep imports, not the feature barrels. This module is statically reachable from
// the entry, so a barrel would put its whole feature into the first load: the one
// of the baseplate re-exports BaseplatePage, which brings three and drei.
import { designAdapter } from '@/features/bin-designer/sync/designAdapter';
import { designVersionAdapter } from '@/features/bin-designer/sync/designVersionAdapter';
import {
  cutoutFolderAdapter,
  cutoutItemAdapter,
} from '@/features/bin-designer/sync/cutoutLibraryAdapters';
import { baseplateAdapter } from '@/features/baseplate/sync/baseplateAdapter';

export const syncAdapters: SyncAdapters = {
  layouts: layoutAdapter,
  designs: designAdapter,
  baseplates: baseplateAdapter,
  designVersions: designVersionAdapter,
  folders: folderAdapter,
  cutoutItems: cutoutItemAdapter,
  cutoutFolders: cutoutFolderAdapter,
  settings: settingsAdapter,
};
