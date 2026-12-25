let depth = 0;

/**
 * Runs a layout edit that the app makes by itself, such as a bin that takes the new shape of its
 * design. The layout store marks it as a local edit, so a listener that follows only the person's
 * own edits asks {@link isAutomatic}.
 */
export function asAutomatic(edit: () => void): void {
  depth += 1;
  try {
    edit();
  } finally {
    depth -= 1;
  }
}

export const isAutomatic = (): boolean => depth > 0;
