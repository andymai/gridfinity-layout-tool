export function focusFromKeyboard(target: Element): boolean {
  try {
    return target.matches(':focus-visible');
  } catch {
    // A browser without the selector throws.
    return true;
  }
}
