import { announceReturn } from '@/shared/supporter/returnTab';
import type { ReturnKind } from '@/shared/supporter/returnTab';
import { lightRoot } from '@/shell/lightRoot';
import { ReturnTab } from '@/shell/ReturnTab';

/** Tells the tab where the maker works, and closes this one. A browser that does not allow that shows the page. */
export function runReturnTabBoot(kind: ReturnKind): Promise<void> {
  const show = lightRoot();
  announceReturn(kind);
  window.close();
  return show(<ReturnTab kind={kind} />);
}
