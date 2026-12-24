import { CONSTRAINTS } from '@/core/constants';

/**
 * A bin label for a design of this name. A bin label holds fewer characters
 * than a design name, and `bin.add` refuses a longer one.
 */
export function binLabelFor(name: string): string {
  const max = CONSTRAINTS.LABEL_MAX_LENGTH;
  if (name.length <= max) return name;
  let kept = '';
  for (const char of name) {
    if (kept.length + char.length > max - 1) break;
    kept += char;
  }
  return `${kept.trimEnd()}…`;
}
