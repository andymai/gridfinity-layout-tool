import { useResponsive } from './useResponsive';

/**
 * Below this width the full support links squeeze a tool's name to a few
 * letters, and one more header item (a save label, collaborators) pushes
 * Export over undo.
 */
const COMPACT_LINKS_BELOW_PX = 1100;

/**
 * Whether a tool's header folds its support links into the More menu. The three
 * tool headers share the rule, so the controls beside the links keep one place
 * when the maker changes tools.
 */
export function useCompactHeaderLinks(): boolean {
  const { isDesktop, viewportWidth } = useResponsive();
  return !isDesktop || viewportWidth < COMPACT_LINKS_BELOW_PX;
}
