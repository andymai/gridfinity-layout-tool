import { useEffect } from 'react';
import { isAppDataCleared } from '@/core/storage/dataCleared';

/**
 * Asks before the tab closes or reloads, until the function that it returns
 * runs. For work that outlives the component that started it.
 */
export function holdUnload(isSaved?: () => boolean): () => void {
  const guard = (event: BeforeUnloadEvent): void => {
    if (isAppDataCleared() || isSaved?.()) return;
    event.preventDefault();
  };
  window.addEventListener('beforeunload', guard);
  return () => window.removeEventListener('beforeunload', guard);
}

/**
 * Asks before the tab closes or reloads while `active` is true. The listener
 * exists only while active: a standing `beforeunload` listener keeps Firefox
 * from putting the page in the back/forward cache.
 *
 * `isSaved` (a stable function) is asked as the page goes: a save that just ended
 * lets it go before React has drawn that save.
 */
export function useBeforeUnloadGuard(active: boolean, isSaved?: () => boolean): void {
  useEffect(() => (active ? holdUnload(isSaved) : undefined), [active, isSaved]);
}
