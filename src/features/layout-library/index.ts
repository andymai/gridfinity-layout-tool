// LayoutManagerModal intentionally excluded - only used via dynamic import (Header) for code-splitting
export { LayoutQuickSwitch } from './components/LayoutQuickSwitch';
export { FolderBreadcrumb } from './components/LayoutManagerModal/FolderBreadcrumb';
export { FolderPickList } from './components/LayoutManagerModal/FolderPickList';

// Note: useLayoutSwitcher moved to @/shared/hooks (re-exported for backward compatibility)
export { useLayoutSwitcher } from '@/shared/hooks';
export { useLayoutRouting } from './hooks/useLayoutRouting';
export { useDrawerLinkImport } from './hooks/useDrawerLinkImport';
