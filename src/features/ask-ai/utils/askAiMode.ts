/** The tool that the reader is in while they ask. */
export type AskAiMode = 'layout' | 'designer' | 'baseplate';

/**
 * The page value that a question carries to the server, which names the
 * tool and the part of it in view. The server words only the values it
 * knows, so a new value here needs its words there too.
 */
export function pageFor(mode: AskAiMode, binSelected: boolean): string {
  if (mode === 'designer') return 'app/designer';
  if (mode === 'baseplate') return 'app/baseplate';
  return binSelected ? 'app/layout/bin' : 'app/layout';
}

/** The tool of a page value, or null for a page from outside the app's tools. */
export function modeOf(page: string): AskAiMode | null {
  if (page === 'app/layout' || page.startsWith('app/layout/')) return 'layout';
  if (page === 'app/designer' || page.startsWith('app/designer/')) return 'designer';
  if (page === 'app/baseplate' || page.startsWith('app/baseplate/')) return 'baseplate';
  return null;
}
