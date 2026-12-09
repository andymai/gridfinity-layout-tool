let cleared = false;

/**
 * True from the start of a full data clear until the page reloads. A module
 * that holds state in memory checks it before a save, or the save puts cleared
 * data back.
 */
export const isAppDataCleared = (): boolean => cleared;

export function markAppDataCleared(): void {
  cleared = true;
}
